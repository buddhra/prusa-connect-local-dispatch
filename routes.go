package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sync/atomic"

	"github.com/prusa3d/prusa-connect/sdk/fault"
	"github.com/prusa3d/prusa-connect/sdk/routesapi"
)

// maxBody bounds a request body. Every body here is a few fields.
const maxBody = 16 << 10

// queueStore is the store the routes serve. It is set once the host has said
// where the data directory is, which comes before the first request.
//
//nolint:gochecknoglobals // set once by plugin.configure, read by every route.
var queueStore atomic.Pointer[Store]

// faultOf gives a refusal of the store its code.
func faultOf(err error) *fault.Fault {
	detail := err.Error()

	switch {
	case errors.Is(err, ErrNoJob):
		return JobNotFound.New(detail)
	case errors.Is(err, ErrNoCopy):
		return CopyNotFound.New(detail)
	case errors.Is(err, ErrInvalid):
		return Invalid.New(detail)
	case errors.Is(err, ErrClosed):
		return JobIsCancelled.New(detail)
	case errors.Is(err, ErrNothing):
		return NothingLeft.New(detail)
	case errors.Is(err, ErrTaken):
		return PrinterTaken.New(detail)
	case errors.Is(err, ErrBusy):
		return JobBusy.New(detail)
	case errors.Is(err, ErrFull):
		return QueueFull.New(detail)
	case errors.Is(err, ErrNoData):
		return NoData.New(detail)
	default:
		return StoreFailed.New(detail)
	}
}

// read decodes a JSON body into into, and refuses a body that is not one.
func read(w http.ResponseWriter, r *http.Request, into any) bool {
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxBody+1))
	if err != nil || len(raw) > maxBody {
		refuse(w, r, Invalid.New("the body is longer than this route takes"))

		return false
	}

	if err = json.Unmarshal(raw, into); err != nil {
		refuse(w, r, Invalid.New("the body is not the JSON this route takes: "+err.Error()))

		return false
	}

	return true
}

// handler is one route, given the store.
type handler func(store *Store, w http.ResponseWriter, r *http.Request)

// served wraps a route so that it runs only once the module has its store.
func served(route handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		store := queueStore.Load()
		if store == nil {
			refuse(w, r, faultOf(ErrNoData))

			return
		}

		route(store, w, r)
	}
}

// done answers the queue after a change, or the change's refusal.
func done(w http.ResponseWriter, r *http.Request, status int, queue Queue, err error) {
	if err != nil {
		refuse(w, r, faultOf(err))

		return
	}

	answer(w, status, queue)
}

// routes is the surface this module serves. The host decides who may call it:
// view_resource on the instance for a GET and operate_resource for the rest.
func routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /queue", served(func(store *Store, w http.ResponseWriter, _ *http.Request) {
		answer(w, http.StatusOK, store.Read())
	}))

	mux.HandleFunc("POST /jobs", served(func(store *Store, w http.ResponseWriter, r *http.Request) {
		var sent NewJob
		if !read(w, r, &sent) {
			return
		}

		queue, id, err := store.Add(routesapi.PrincipalOf(r), sent)
		if err != nil {
			refuse(w, r, faultOf(err))

			return
		}

		answer(w, http.StatusCreated, struct {
			Queue

			JobID string `json:"job_id"`
		}{Queue: queue, JobID: id})
	}))

	mux.HandleFunc("PATCH /jobs/{job}", served(func(store *Store, w http.ResponseWriter, r *http.Request) {
		var sent struct {
			Quantity int `json:"quantity"`
		}
		if !read(w, r, &sent) {
			return
		}

		queue, err := store.SetQuantity(r.PathValue("job"), sent.Quantity)
		done(w, r, http.StatusOK, queue, err)
	}))

	mux.HandleFunc("POST /jobs/{job}/move", served(func(store *Store, w http.ResponseWriter, r *http.Request) {
		var sent struct {
			Position int `json:"position"`
		}
		if !read(w, r, &sent) {
			return
		}

		queue, err := store.Move(r.PathValue("job"), sent.Position)
		done(w, r, http.StatusOK, queue, err)
	}))

	mux.HandleFunc("POST /jobs/{job}/cancel", served(func(store *Store, w http.ResponseWriter, r *http.Request) {
		queue, err := store.Cancel(r.PathValue("job"))
		done(w, r, http.StatusOK, queue, err)
	}))

	mux.HandleFunc("DELETE /jobs/{job}", served(func(store *Store, w http.ResponseWriter, r *http.Request) {
		queue, err := store.Remove(r.PathValue("job"))
		done(w, r, http.StatusOK, queue, err)
	}))

	mux.HandleFunc("POST /jobs/{job}/copies", served(func(store *Store, w http.ResponseWriter, r *http.Request) {
		var sent struct {
			Device  string `json:"device"`
			Printer string `json:"printer"`
		}
		if !read(w, r, &sent) {
			return
		}

		queue, claimed, err := store.Claim(routesapi.PrincipalOf(r), r.PathValue("job"), sent.Device, sent.Printer)
		if err != nil {
			refuse(w, r, faultOf(err))

			return
		}

		answer(w, http.StatusCreated, struct {
			Queue

			Copy Copy `json:"copy"`
		}{Queue: queue, Copy: claimed})
	}))

	mux.HandleFunc("PATCH /jobs/{job}/copies/{copy}",
		served(func(store *Store, w http.ResponseWriter, r *http.Request) {
			var sent CopyChange
			if !read(w, r, &sent) {
				return
			}

			queue, err := store.SetCopy(r.PathValue("job"), r.PathValue("copy"), sent)
			done(w, r, http.StatusOK, queue, err)
		}))

	// Everything else is this module's own refusal, by code.
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		refuse(w, r, RouteNotFound.
			New("this module serves no route at "+r.URL.Path).
			With(fault.StringParam("path", r.URL.Path)))
	})

	return mux
}

// answer writes one JSON body.
func answer(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)

	_ = json.NewEncoder(w).Encode(body)
}
