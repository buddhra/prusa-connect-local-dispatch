package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

// The states of one copy. A copy is one print of a job's file on one printer.
const (
	// CopyClaimed is a printer reserved for a copy that a page is adding to
	// the printer's Print queue right now.
	CopyClaimed = "claimed"
	// CopyQueued is a copy that waits in the printer's Print queue.
	CopyQueued = "queued"
	// CopyPrinting is a copy the printer is taking or printing.
	CopyPrinting = "printing"
	// CopyDone is a copy that printed to its end.
	CopyDone = "done"
	// CopyFailed is a copy whose print failed or was cancelled on the printer.
	CopyFailed = "failed"
	// CopyRefused is a copy the printer's Print queue did not take.
	CopyRefused = "refused"
	// CopyGone is a copy that left the printer's Print queue without printing.
	CopyGone = "gone"
)

// The states of a job.
const (
	JobOpen      = "open"
	JobCancelled = "cancelled"
)

// claimLife is how long a printer stays reserved for a page that has not said
// what became of the copy. A page that closed mid-send leaves no printer
// reserved for longer.
const claimLife = 2 * time.Minute

// Limits on what one request may ask for.
const (
	maxQuantity = 1000
	maxJobs     = 200
	maxText     = 1024
)

// Copy is one print of a job's file on one printer.
type Copy struct {
	ID      string `json:"id"`
	Device  string `json:"device"`
	Printer string `json:"printer"`
	State   string `json:"state"`
	// EntryID is the id of the entry in the printer's Print queue.
	EntryID string `json:"entry_id,omitempty"`
	// Refusal is the code the Print queue refused the copy with.
	Refusal   string    `json:"refusal,omitempty"`
	By        string    `json:"by"`
	ClaimedAt time.Time `json:"claimed_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// Job is one file to print a number of times, one copy per printer at a time.
type Job struct {
	ID   string `json:"id"`
	Path string `json:"path"`
	Name string `json:"name"`
	Size int64  `json:"size"`
	// Model is the printer type the file is for, as the server spells it.
	Model string `json:"model"`
	// Tag narrows the printers to those that carry it. Empty is every printer.
	Tag              string    `json:"tag,omitempty"`
	Quantity         int       `json:"quantity"`
	EstimatedSeconds int64     `json:"estimated_seconds,omitempty"`
	State            string    `json:"state"`
	CreatedBy        string    `json:"created_by"`
	CreatedAt        time.Time `json:"created_at"`
	Copies           []Copy    `json:"copies"`
	// Remaining is how many copies no printer has yet. It is worked out on
	// every read and never stored.
	Remaining int `json:"remaining"`
}

// Queue is the one list every person shares, in the order the jobs are served.
type Queue struct {
	// Rev grows by one on every change.
	Rev  uint64 `json:"rev"`
	Jobs []Job  `json:"jobs"`
}

// The refusals of the store. routes.go gives each its code.
var (
	ErrNoJob      = errors.New("no job has that id")
	ErrNoCopy     = errors.New("the job has no copy of that id")
	ErrInvalid    = errors.New("the request is not valid")
	ErrClosed     = errors.New("the job is cancelled")
	ErrNothing    = errors.New("every copy of the job has a printer")
	ErrTaken      = errors.New("the printer already holds a copy that has not started")
	ErrBusy       = errors.New("the job still has copies on printers")
	ErrFull       = errors.New("the queue holds as many jobs as it keeps")
	ErrNoData     = errors.New("no data directory was granted")
	errStoreWrite = errors.New("the queue could not be written")
)

// counts says whether a copy in this state stands for one of the job's
// quantity. A failed print counts: it is not sent again by itself. A copy that
// was refused, or left the Print queue without printing, does not.
func counts(state string) bool {
	switch state {
	case CopyClaimed, CopyQueued, CopyPrinting, CopyDone, CopyFailed:
		return true
	default:
		return false
	}
}

// staged says whether a copy holds its printer: it is on the way to the
// printer's queue or waits in it.
func staged(state string) bool { return state == CopyClaimed || state == CopyQueued }

// live says whether a copy is still on a printer.
func live(state string) bool { return staged(state) || state == CopyPrinting }

func (j Job) committed() int {
	total := 0

	for _, copied := range j.Copies {
		if counts(copied.State) {
			total++
		}
	}

	return total
}

// Store keeps the queue in one file of the module's data directory. Every
// change is made under one lock and written before it is answered.
type Store struct {
	mu    sync.Mutex
	path  string
	queue Queue
	now   func() time.Time
	newID func() string
}

func randomID() string {
	raw := make([]byte, 8)
	// crypto/rand does not fail on the platforms this module is built for.
	_, _ = rand.Read(raw)

	return hex.EncodeToString(raw)
}

// OpenStore reads the queue kept in dir, or starts an empty one.
func OpenStore(dir string) (*Store, error) {
	store := &Store{path: filepath.Join(dir, "queue.json"), now: time.Now, newID: randomID}

	raw, err := os.ReadFile(store.path)

	switch {
	case errors.Is(err, os.ErrNotExist):
		return store, nil
	case err != nil:
		return nil, fmt.Errorf("read the queue: %w", err)
	}

	if err = json.Unmarshal(raw, &store.queue); err != nil {
		return nil, fmt.Errorf("the queue file %s is not readable: %w", store.path, err)
	}

	return store, nil
}

// save writes the queue beside its file and moves it into place, so a stop in
// the middle leaves the queue as it was.
func (s *Store) save() error {
	raw, err := json.Marshal(s.queue)
	if err != nil {
		return fmt.Errorf("%w: %w", errStoreWrite, err)
	}

	next := s.path + ".next"
	if err = os.WriteFile(next, raw, 0o600); err != nil {
		return fmt.Errorf("%w: %w", errStoreWrite, err)
	}

	if err = os.Rename(next, s.path); err != nil {
		return fmt.Errorf("%w: %w", errStoreWrite, err)
	}

	return nil
}

// expire drops every claim no page settled in time. It answers whether it
// dropped any.
func (s *Store) expire() bool {
	limit := s.now().Add(-claimLife)
	dropped := false

	for index := range s.queue.Jobs {
		job := &s.queue.Jobs[index]
		job.Copies = slices.DeleteFunc(job.Copies, func(copied Copy) bool {
			old := copied.State == CopyClaimed && copied.ClaimedAt.Before(limit)
			dropped = dropped || old

			return old
		})
	}

	return dropped
}

// view is the queue as a caller reads it, with what each job still needs.
func (s *Store) view() Queue {
	out := Queue{Rev: s.queue.Rev, Jobs: make([]Job, len(s.queue.Jobs))}

	for index, job := range s.queue.Jobs {
		job.Copies = slices.Clone(job.Copies)
		if job.Copies == nil {
			job.Copies = []Copy{}
		}

		if job.State == JobOpen {
			job.Remaining = max(0, job.Quantity-job.committed())
		}

		out.Jobs[index] = job
	}

	return out
}

// change runs one change under the lock and writes the queue when the change
// went through. A change that fails leaves the queue as it was.
func (s *Store) change(apply func() error) (Queue, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	before, err := json.Marshal(s.queue)
	if err != nil {
		return Queue{}, fmt.Errorf("%w: %w", errStoreWrite, err)
	}

	s.expire()

	failed := apply()
	if failed == nil {
		s.queue.Rev++
		failed = s.save()
	}

	if failed != nil {
		// The copy made before the change is put back whole.
		var kept Queue
		if json.Unmarshal(before, &kept) == nil {
			s.queue = kept
		}

		return Queue{}, failed
	}

	return s.view(), nil
}

// Read answers the queue.
func (s *Store) Read() Queue {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.expire() {
		s.queue.Rev++
		// A queue that cannot be written still answers what it holds.
		_ = s.save()
	}

	return s.view()
}

func (s *Store) job(id string) (*Job, error) {
	for index := range s.queue.Jobs {
		if s.queue.Jobs[index].ID == id {
			return &s.queue.Jobs[index], nil
		}
	}

	return nil, ErrNoJob
}

// NewJob is what a person sends to add a job.
type NewJob struct {
	Path             string `json:"path"`
	Name             string `json:"name"`
	Size             int64  `json:"size"`
	Model            string `json:"model"`
	Tag              string `json:"tag"`
	Quantity         int    `json:"quantity"`
	EstimatedSeconds int64  `json:"estimated_seconds"`
}

func (n NewJob) check() error {
	switch {
	case n.Path == "" || len(n.Path) > maxText:
		return fmt.Errorf("%w: path names the file on the printer, in at most %d bytes", ErrInvalid, maxText)
	case n.Name == "" || len(n.Name) > maxText:
		return fmt.Errorf("%w: name is the file's name, in at most %d bytes", ErrInvalid, maxText)
	case n.Model == "" || len(n.Model) > maxText || len(n.Tag) > maxText:
		return fmt.Errorf("%w: model names the printer type, and tag may narrow it", ErrInvalid)
	case n.Size < 0 || n.EstimatedSeconds < 0:
		return fmt.Errorf("%w: size and estimated_seconds are not negative", ErrInvalid)
	case n.Quantity < 1 || n.Quantity > maxQuantity:
		return fmt.Errorf("%w: quantity is from 1 to %d", ErrInvalid, maxQuantity)
	}

	return nil
}

// Add puts a job at the end of the queue and answers its id.
func (s *Store) Add(by string, sent NewJob) (Queue, string, error) {
	if err := sent.check(); err != nil {
		return Queue{}, "", err
	}

	id := ""

	queue, err := s.change(func() error {
		if len(s.queue.Jobs) >= maxJobs {
			return ErrFull
		}

		id = s.newID()
		s.queue.Jobs = append(s.queue.Jobs, Job{
			ID: id, Path: sent.Path, Name: sent.Name, Size: sent.Size, Model: sent.Model,
			Tag: sent.Tag, Quantity: sent.Quantity, EstimatedSeconds: sent.EstimatedSeconds,
			State: JobOpen, CreatedBy: by, CreatedAt: s.now().UTC(), Copies: []Copy{},
		})

		return nil
	})

	return queue, id, err
}

// SetQuantity changes how many copies a job is for. It cannot go below the
// copies that already have a printer.
func (s *Store) SetQuantity(id string, quantity int) (Queue, error) {
	return s.change(func() error {
		job, err := s.job(id)
		if err != nil {
			return err
		}

		if job.State != JobOpen {
			return ErrClosed
		}

		if quantity < 1 || quantity > maxQuantity || quantity < job.committed() {
			return fmt.Errorf("%w: quantity is from %d to %d, because %d copies already have a printer",
				ErrInvalid, max(1, job.committed()), maxQuantity, job.committed())
		}

		job.Quantity = quantity

		return nil
	})
}

// Move puts a job at a position in the queue, 0 being the first served.
func (s *Store) Move(id string, position int) (Queue, error) {
	return s.change(func() error {
		at := slices.IndexFunc(s.queue.Jobs, func(job Job) bool { return job.ID == id })
		if at < 0 {
			return ErrNoJob
		}

		job := s.queue.Jobs[at]
		rest := slices.Delete(s.queue.Jobs, at, at+1)
		position = min(max(position, 0), len(rest))
		s.queue.Jobs = slices.Insert(rest, position, job)

		return nil
	})
}

// Cancel closes a job: no further copy is given a printer. The copies already
// on printers stay, and the page takes the waiting ones off their queues.
func (s *Store) Cancel(id string) (Queue, error) {
	return s.change(func() error {
		job, err := s.job(id)
		if err != nil {
			return err
		}

		job.State = JobCancelled
		job.Copies = slices.DeleteFunc(job.Copies, func(copied Copy) bool { return copied.State == CopyClaimed })

		return nil
	})
}

// Remove takes a job off the list. A job with copies still on printers stays.
func (s *Store) Remove(id string) (Queue, error) {
	return s.change(func() error {
		job, err := s.job(id)
		if err != nil {
			return err
		}

		if slices.ContainsFunc(job.Copies, func(copied Copy) bool { return live(copied.State) }) {
			return ErrBusy
		}

		s.queue.Jobs = slices.DeleteFunc(s.queue.Jobs, func(other Job) bool { return other.ID == id })

		return nil
	})
}

// Claim reserves one printer for one copy of a job and answers the copy. It is
// refused when the job needs no further copy, or when the printer already
// holds a copy of any job that has not started.
func (s *Store) Claim(by, id, device, printer string) (Queue, Copy, error) {
	if device == "" || len(device) > maxText || len(printer) > maxText {
		return Queue{}, Copy{}, fmt.Errorf("%w: device is the printer's id", ErrInvalid)
	}

	var claimed Copy

	queue, err := s.change(func() error {
		job, err := s.job(id)
		if err != nil {
			return err
		}

		if job.State != JobOpen {
			return ErrClosed
		}

		if job.committed() >= job.Quantity {
			return ErrNothing
		}

		for _, other := range s.queue.Jobs {
			for _, copied := range other.Copies {
				if copied.Device == device && staged(copied.State) {
					return ErrTaken
				}
			}
		}

		now := s.now().UTC()
		claimed = Copy{
			ID: s.newID(), Device: device, Printer: printer, State: CopyClaimed,
			By: by, ClaimedAt: now, UpdatedAt: now,
		}
		job.Copies = append(job.Copies, claimed)

		return nil
	})

	return queue, claimed, err
}

// CopyChange is what a page says became of a copy.
type CopyChange struct {
	State   string `json:"state"`
	EntryID string `json:"entry_id"`
	Refusal string `json:"refusal"`
}

// SetCopy records what became of a copy.
func (s *Store) SetCopy(id, copyID string, sent CopyChange) (Queue, error) {
	switch sent.State {
	case CopyQueued, CopyPrinting, CopyDone, CopyFailed, CopyRefused, CopyGone:
	default:
		return Queue{}, fmt.Errorf("%w: state is queued, printing, done, failed, refused or gone", ErrInvalid)
	}

	if len(sent.EntryID) > maxText || len(sent.Refusal) > maxText {
		return Queue{}, fmt.Errorf("%w: entry_id and refusal are at most %d bytes", ErrInvalid, maxText)
	}

	return s.change(func() error {
		job, err := s.job(id)
		if err != nil {
			return err
		}

		at := slices.IndexFunc(job.Copies, func(copied Copy) bool { return copied.ID == copyID })
		if at < 0 {
			return ErrNoCopy
		}

		copied := &job.Copies[at]
		copied.State = sent.State
		copied.UpdatedAt = s.now().UTC()

		if sent.EntryID != "" {
			copied.EntryID = sent.EntryID
		}

		if sent.Refusal != "" {
			copied.Refusal = sent.Refusal
		}

		return nil
	})
}
