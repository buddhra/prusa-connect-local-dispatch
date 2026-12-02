package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// testStore is a store in a fresh directory, with a clock the test moves and
// ids that count up.
func testStore(t *testing.T) (*Store, *time.Time) {
	t.Helper()

	store, err := OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("open the store: %v", err)
	}

	now := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)
	serial := 0
	store.now = func() time.Time { return now }
	store.newID = func() string {
		serial++

		return fmt.Sprintf("id-%d", serial)
	}

	return store, &now
}

func bracket(quantity int) NewJob {
	return NewJob{Path: "usb/a/bracket.bgcode", Name: "bracket.bgcode", Size: 4096, Model: "MK4S", Quantity: quantity}
}

func mustAdd(t *testing.T, store *Store, quantity int) string {
	t.Helper()

	_, id, err := store.Add("user:ada", bracket(quantity))
	if err != nil {
		t.Fatalf("add a job: %v", err)
	}

	return id
}

func mustClaim(t *testing.T, store *Store, job, device string) Copy {
	t.Helper()

	_, claimed, err := store.Claim("user:ada", job, device, device)
	if err != nil {
		t.Fatalf("claim %s for %s: %v", device, job, err)
	}

	return claimed
}

func TestAJobSaysHowManyCopiesStillNeedAPrinter(t *testing.T) {
	store, _ := testStore(t)
	job := mustAdd(t, store, 3)

	first := mustClaim(t, store, job, "p1")
	mustClaim(t, store, job, "p2")

	if got := store.Read().Jobs[0].Remaining; got != 1 {
		t.Fatalf("remaining is %d after two claims of three, want 1", got)
	}

	// A copy the Print queue refused goes back to the copies that need a printer.
	if _, err := store.SetCopy(job, first.ID, CopyChange{State: CopyRefused, Refusal: "X"}); err != nil {
		t.Fatalf("set the copy: %v", err)
	}

	if got := store.Read().Jobs[0].Remaining; got != 2 {
		t.Fatalf("remaining is %d after a refusal, want 2", got)
	}
}

func TestAFailedPrintIsNotSentAgainByItself(t *testing.T) {
	store, _ := testStore(t)
	job := mustAdd(t, store, 1)
	claimed := mustClaim(t, store, job, "p1")

	if _, err := store.SetCopy(job, claimed.ID, CopyChange{State: CopyFailed}); err != nil {
		t.Fatalf("set the copy: %v", err)
	}

	if got := store.Read().Jobs[0].Remaining; got != 0 {
		t.Fatalf("remaining is %d after a failed print, want 0", got)
	}
}

func TestAJobNeverGetsMoreCopiesThanItsQuantity(t *testing.T) {
	store, _ := testStore(t)
	job := mustAdd(t, store, 1)
	mustClaim(t, store, job, "p1")

	if _, _, err := store.Claim("user:bob", job, "p2", "p2"); !errors.Is(err, ErrNothing) {
		t.Fatalf("a second claim of one copy answered %v, want ErrNothing", err)
	}
}

func TestAPrinterHoldsOneCopyThatHasNotStarted(t *testing.T) {
	store, _ := testStore(t)
	first := mustAdd(t, store, 2)
	second := mustAdd(t, store, 2)
	claimed := mustClaim(t, store, first, "p1")

	// Neither the same job nor another job gets the printer while it holds one.
	for _, job := range []string{first, second} {
		if _, _, err := store.Claim("user:bob", job, "p1", "p1"); !errors.Is(err, ErrTaken) {
			t.Fatalf("a second claim of p1 answered %v, want ErrTaken", err)
		}
	}

	// Once the copy prints, the printer may hold the next one.
	if _, err := store.SetCopy(first, claimed.ID, CopyChange{State: CopyPrinting, EntryID: "e1"}); err != nil {
		t.Fatalf("set the copy: %v", err)
	}

	mustClaim(t, store, second, "p1")
}

func TestAClaimNobodySettlesIsGivenBack(t *testing.T) {
	store, now := testStore(t)
	job := mustAdd(t, store, 1)
	mustClaim(t, store, job, "p1")

	*now = now.Add(claimLife + time.Second)

	queue := store.Read()
	if len(queue.Jobs[0].Copies) != 0 || queue.Jobs[0].Remaining != 1 {
		t.Fatalf("the stale claim is still held: %+v", queue.Jobs[0])
	}

	mustClaim(t, store, job, "p1")
}

func TestTheQuantityCannotGoBelowTheCopiesThatHaveAPrinter(t *testing.T) {
	store, _ := testStore(t)
	job := mustAdd(t, store, 3)
	mustClaim(t, store, job, "p1")
	mustClaim(t, store, job, "p2")

	if _, err := store.SetQuantity(job, 1); !errors.Is(err, ErrInvalid) {
		t.Fatalf("a quantity below the copies on printers answered %v, want ErrInvalid", err)
	}

	queue, err := store.SetQuantity(job, 5)
	if err != nil || queue.Jobs[0].Remaining != 3 {
		t.Fatalf("raising the quantity answered %v and remaining %d, want 3", err, queue.Jobs[0].Remaining)
	}
}

func TestMovingAJobChangesTheOrder(t *testing.T) {
	store, _ := testStore(t)
	first, second, third := mustAdd(t, store, 1), mustAdd(t, store, 1), mustAdd(t, store, 1)

	queue, err := store.Move(third, 0)
	if err != nil {
		t.Fatalf("move: %v", err)
	}

	got := []string{queue.Jobs[0].ID, queue.Jobs[1].ID, queue.Jobs[2].ID}
	if got[0] != third || got[1] != first || got[2] != second {
		t.Fatalf("the order is %v, want %v first", got, third)
	}

	// A position past the end is the end.
	queue, _ = store.Move(third, 99)
	if queue.Jobs[2].ID != third {
		t.Fatalf("a position past the end did not put the job last: %v", queue.Jobs)
	}
}

func TestACancelledJobTakesNoFurtherCopyAndLeavesWhenItsPrintersAreDone(t *testing.T) {
	store, _ := testStore(t)
	job := mustAdd(t, store, 3)
	claimed := mustClaim(t, store, job, "p1")

	if _, err := store.SetCopy(job, claimed.ID, CopyChange{State: CopyQueued, EntryID: "e1"}); err != nil {
		t.Fatalf("set the copy: %v", err)
	}

	queue, err := store.Cancel(job)
	if err != nil || queue.Jobs[0].State != JobCancelled || queue.Jobs[0].Remaining != 0 {
		t.Fatalf("cancel answered %v and %+v", err, queue.Jobs[0])
	}

	if _, _, err = store.Claim("user:ada", job, "p2", "p2"); !errors.Is(err, ErrClosed) {
		t.Fatalf("a claim on a cancelled job answered %v, want ErrClosed", err)
	}

	if _, err = store.Remove(job); !errors.Is(err, ErrBusy) {
		t.Fatalf("removing a job with a copy on a printer answered %v, want ErrBusy", err)
	}

	if _, err = store.SetCopy(job, claimed.ID, CopyChange{State: CopyGone}); err != nil {
		t.Fatalf("set the copy: %v", err)
	}

	if queue, err = store.Remove(job); err != nil || len(queue.Jobs) != 0 {
		t.Fatalf("removing the job answered %v and %d jobs", err, len(queue.Jobs))
	}
}

func TestTheQueueSurvivesARestart(t *testing.T) {
	dir := t.TempDir()

	store, err := OpenStore(dir)
	if err != nil {
		t.Fatalf("open: %v", err)
	}

	_, id, err := store.Add("user:ada", bracket(2))
	if err != nil {
		t.Fatalf("add: %v", err)
	}

	again, err := OpenStore(dir)
	if err != nil {
		t.Fatalf("open again: %v", err)
	}

	queue := again.Read()
	if len(queue.Jobs) != 1 || queue.Jobs[0].ID != id || queue.Jobs[0].CreatedBy != "user:ada" {
		t.Fatalf("the queue read back is %+v", queue)
	}
}

func TestAChangeThatCannotBeWrittenChangesNothing(t *testing.T) {
	store, _ := testStore(t)
	mustAdd(t, store, 1)

	// The file's folder goes away, so the next write fails.
	if err := os.RemoveAll(filepath.Dir(store.path)); err != nil {
		t.Fatalf("remove the folder: %v", err)
	}

	if _, _, err := store.Add("user:ada", bracket(1)); !errors.Is(err, errStoreWrite) {
		t.Fatalf("a write with no folder answered %v, want errStoreWrite", err)
	}

	if got := len(store.Read().Jobs); got != 1 {
		t.Fatalf("the queue holds %d jobs after a failed write, want 1", got)
	}
}

func TestAJobThatNamesNoFileIsRefused(t *testing.T) {
	store, _ := testStore(t)

	for _, bad := range []NewJob{
		{Name: "a", Model: "MK4S", Quantity: 1},
		{Path: "usb/a", Model: "MK4S", Quantity: 1},
		{Path: "usb/a", Name: "a", Quantity: 1},
		{Path: "usb/a", Name: "a", Model: "MK4S", Quantity: 0},
		{Path: "usb/a", Name: "a", Model: "MK4S", Quantity: maxQuantity + 1},
	} {
		if _, _, err := store.Add("user:ada", bad); !errors.Is(err, ErrInvalid) {
			t.Fatalf("%+v answered %v, want ErrInvalid", bad, err)
		}
	}
}
