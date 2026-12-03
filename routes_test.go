package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/prusa3d/prusa-connect/sdk/routesapi"
)

// call sends one request to the routes and answers the status and the body.
func call(t *testing.T, method, path, body string) (int, map[string]any) {
	t.Helper()

	recorder := httptest.NewRecorder()
	routes().ServeHTTP(recorder, httptest.NewRequest(method, path, strings.NewReader(body)))

	var answered map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &answered); err != nil {
		t.Fatalf("%s %s answered a body that is not JSON: %v", method, path, err)
	}

	return recorder.Code, answered
}

// withStore serves the routes from a fresh store for one test.
func withStore(t *testing.T) {
	t.Helper()

	store, err := OpenStore(t.TempDir())
	if err != nil {
		t.Fatalf("open the store: %v", err)
	}

	queueStore.Store(store)
	t.Cleanup(func() { queueStore.Store(nil) })
}

const newJob = `{"path":"usb/a/bracket.bgcode","name":"bracket.bgcode","size":4096,"model":"MK4S","quantity":2}`

func TestAJobGoesThroughTheRoutes(t *testing.T) {
	withStore(t)

	status, added := call(t, http.MethodPost, "/jobs", newJob)
	if status != http.StatusCreated {
		t.Fatalf("POST /jobs answered %d: %v", status, added)
	}

	job, _ := added["job_id"].(string)

	status, claimed := call(t, http.MethodPost, "/jobs/"+job+"/copies", `{"device":"p1","printer":"401"}`)
	if status != http.StatusCreated {
		t.Fatalf("the claim answered %d: %v", status, claimed)
	}

	copyID, _ := claimed["copy"].(map[string]any)["id"].(string)

	if status, _ = call(t, http.MethodPatch, "/jobs/"+job+"/copies/"+copyID,
		`{"state":"queued","entry_id":"e1"}`); status != http.StatusOK {
		t.Fatalf("settling the copy answered %d", status)
	}

	if status, _ = call(t, http.MethodPatch, "/jobs/"+job, `{"quantity":5}`); status != http.StatusOK {
		t.Fatalf("the quantity answered %d", status)
	}

	if status, _ = call(t, http.MethodPost, "/jobs/"+job+"/move", `{"position":0}`); status != http.StatusOK {
		t.Fatalf("the move answered %d", status)
	}

	status, queue := call(t, http.MethodGet, "/queue", "")
	if status != http.StatusOK {
		t.Fatalf("GET /queue answered %d", status)
	}

	first, _ := queue["jobs"].([]any)[0].(map[string]any)
	if first["remaining"] != float64(4) || first["quantity"] != float64(5) {
		t.Fatalf("the job reads %v, want quantity 5 and remaining 4", first)
	}

	if status, _ = call(t, http.MethodPost, "/jobs/"+job+"/cancel", ""); status != http.StatusOK {
		t.Fatalf("the cancel answered %d", status)
	}
}

func TestEachRefusalCarriesItsCode(t *testing.T) {
	withStore(t)

	_, added := call(t, http.MethodPost, "/jobs", strings.Replace(newJob, `"quantity":2`, `"quantity":1`, 1))
	job, _ := added["job_id"].(string)

	call(t, http.MethodPost, "/jobs/"+job+"/copies", `{"device":"p1"}`)

	for _, tried := range []struct {
		method, path, body string
		status             int
		code               string
	}{
		{http.MethodPost, "/jobs", `{"quantity":1}`, http.StatusBadRequest, "INVALID"},
		{http.MethodPost, "/jobs", `not json`, http.StatusBadRequest, "INVALID"},
		{http.MethodPatch, "/jobs/nope", `{"quantity":1}`, http.StatusNotFound, "JOB_NOT_FOUND"},
		{http.MethodPatch, "/jobs/" + job + "/copies/nope", `{"state":"done"}`, http.StatusNotFound, "COPY_NOT_FOUND"},
		{http.MethodPost, "/jobs/" + job + "/copies", `{"device":"p2"}`, http.StatusConflict, "NOTHING_LEFT"},
		{http.MethodDelete, "/jobs/" + job, ``, http.StatusConflict, "JOB_BUSY"},
		{http.MethodGet, "/nothing-here", ``, http.StatusNotFound, "ROUTE_NOT_FOUND"},
	} {
		status, problem := call(t, tried.method, tried.path, tried.body)
		code, _ := problem["code"].(string)

		if status != tried.status || !strings.HasSuffix(code, "/"+tried.code) {
			t.Fatalf("%s %s answered %d %s, want %d %s", tried.method, tried.path, status, code, tried.status, tried.code)
		}
	}
}

func TestTheSettingsCarryTheLayout(t *testing.T) {
	layout.Store(&Layout{RackSides: sidesOf("H, G F ; ;I,J"), ShelfSize: 3})
	t.Cleanup(func() { layout.Store(nil) })

	status, body := call(t, http.MethodGet, "/settings", "")
	sides, _ := body["rack_sides"].([]any)

	if status != http.StatusOK || len(sides) != 2 || body["shelf_size"] != float64(3) {
		t.Fatalf("GET /settings answered %d %v", status, body)
	}

	first, _ := sides[0].([]any)
	second, _ := sides[1].([]any)

	if len(first) != 3 || first[2] != "F" || len(second) != 2 || second[0] != "I" {
		t.Fatalf("GET /settings answered the sides %v", sides)
	}

	layout.Store(nil)

	_, body = call(t, http.MethodGet, "/settings", "")
	if none, ok := body["rack_sides"].([]any); !ok || len(none) != 0 {
		t.Fatalf("GET /settings with no layout answered %v", body)
	}
}

func TestWithNoDataDirectoryEveryRouteSaysSo(t *testing.T) {
	queueStore.Store(nil)

	status, problem := call(t, http.MethodGet, "/queue", "")
	code, _ := problem["code"].(string)

	if status != http.StatusServiceUnavailable || !strings.HasSuffix(code, "/NO_DATA") {
		t.Fatalf("GET /queue with no store answered %d %s", status, code)
	}
}

// TestTheFragmentIsOneTheHostTakes holds openapi.json to the check the host
// runs at launch, and to the manifest that names it.
func TestTheFragmentIsOneTheHostTakes(t *testing.T) {
	if _, err := routesapi.ParseFragment(openAPI); err != nil {
		t.Fatalf("the host would refuse openapi.json: %v", err)
	}

	manifest, err := os.ReadFile("module.yaml")
	if err != nil {
		t.Fatalf("read the manifest: %v", err)
	}

	for _, want := range []string{"version: " + string(release), "name: " + name, "data: true"} {
		if !strings.Contains(string(manifest), want) {
			t.Fatalf("module.yaml does not carry %q", want)
		}
	}
}
