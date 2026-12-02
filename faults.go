// The codes this module refuses a caller with.
//
// A refusal a person or a client can see is a registered code, never a bare
// English sentence. The code is what a browser half switches on to choose a
// translation, and the English sentence travels beside it so a log line and an
// untranslated screen still read.
//
// Registering a code takes its documentation with it: what went wrong, what the
// caller should do, whether sending the same request again can work, and the
// parameters the sentence names. The sdk refuses a registration without them.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/prusa3d/prusa-connect/sdk/fault"
)

// faultDomain is the first half of every code below. It is this module's
// namespace, which the host derived from the Go module path github.com/buddhra/prusa-connect-local-dispatch, so no
// other author can register a code under it. The sdk refuses the core
// namespace, which is what keeps this module's codes apart from the server's.
//
//nolint:gochecknoglobals // a domain built once at start-up; a const cannot hold one.
var faultDomain = mustDomain("com.github.aux.buddhra.prusa-connect-local-dispatch")

// The codes this module raises. Add a code here, and nowhere else, so the list
// a client branches on is one file.
//
//nolint:gochecknoglobals // definitions built once at start-up.
var (
	// RouteNotFound: this module does not serve that path.
	RouteNotFound = fault.Register(faultDomain, "ROUTE_NOT_FOUND", http.StatusNotFound, fault.Document(
		"This module does not serve that path",
		"Read openapi.json. Every path in it is relative to the mount the operator gave this module.",
		fault.RetryNever,
		fault.ShowDetail,
		"path",
	))
	// JobNotFound: the shared queue has no job of that id.
	JobNotFound = fault.Register(faultDomain, "JOB_NOT_FOUND", http.StatusNotFound, fault.Document(
		"The shared queue has no job of that id",
		"Read the queue again. Another person may have removed the job.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// CopyNotFound: the job has no copy of that id.
	CopyNotFound = fault.Register(faultDomain, "COPY_NOT_FOUND", http.StatusNotFound, fault.Document(
		"The job has no copy of that id",
		"Read the queue again. A printer reserved for longer than two minutes is given back.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// Invalid: the request is not one this route takes.
	Invalid = fault.Register(faultDomain, "INVALID", http.StatusBadRequest, fault.Document(
		"The request is not one this route takes",
		"Read the detail, which names the field, and send the request again.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// JobIsCancelled: the job is cancelled and takes no change.
	JobIsCancelled = fault.Register(faultDomain, "JOB_CANCELLED", http.StatusConflict, fault.Document(
		"The job is cancelled and takes no change",
		"Add the file to the queue again as a new job.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// NothingLeft: every copy of the job already has a printer.
	NothingLeft = fault.Register(faultDomain, "NOTHING_LEFT", http.StatusConflict, fault.Document(
		"Every copy of the job already has a printer",
		"Nothing to do. Raise the job's quantity to print more.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// PrinterTaken: the printer already holds a copy that has not started.
	PrinterTaken = fault.Register(faultDomain, "PRINTER_TAKEN", http.StatusConflict, fault.Document(
		"The printer already holds a copy that has not started",
		"Give the copy to another printer, or wait until this printer starts the copy it holds.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// JobBusy: the job still has copies on printers.
	JobBusy = fault.Register(faultDomain, "JOB_BUSY", http.StatusConflict, fault.Document(
		"The job still has copies on printers",
		"Cancel the job first, and remove it once its printers are done.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// QueueFull: the shared queue holds as many jobs as it keeps.
	QueueFull = fault.Register(faultDomain, "QUEUE_FULL", http.StatusConflict, fault.Document(
		"The shared queue holds as many jobs as it keeps",
		"Remove jobs that are finished or cancelled, then add the job again.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// NoData: the module was not given a data directory, so it keeps no queue.
	NoData = fault.Register(faultDomain, "NO_DATA", http.StatusServiceUnavailable, fault.Document(
		"The module was not given a data directory, so it keeps no queue",
		"An administrator installs the module again with approve, which grants the directory.",
		fault.RetryNever,
		fault.ShowDetail,
	))
	// StoreFailed: the shared queue could not be written.
	StoreFailed = fault.Register(faultDomain, "STORE_FAILED", http.StatusInternalServerError, fault.Document(
		"The shared queue could not be written",
		"Check the disk the server's data is on, then try again. Nothing was changed.",
		fault.RetryNever,
		fault.ShowDetail,
	))
)

func mustDomain(name string) fault.Domain {
	domain, err := fault.NewDomain(name)
	if err != nil {
		panic(fmt.Sprintf("dispatch: %s is not a fault domain: %v", name, err))
	}

	return domain
}

// refuse writes one refusal as RFC 9457 frames it, which is the shape the
// generated client reads and the shape describeFault reads in the browser half:
// the code, the English sentence, the values that sentence names, and where the
// code is documented.
func refuse(w http.ResponseWriter, r *http.Request, raised *fault.Fault) {
	problem := raised.ProblemJSON(r.URL.Path)

	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(problem.Status)

	_ = json.NewEncoder(w).Encode(problem)
}
