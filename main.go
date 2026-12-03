// Command dispatch is the server half of Dispatch. It keeps the one queue
// of farm jobs every person shares, in a file of the module's data directory,
// and serves it over the routes in routes.go. The browser half under ui/ plans
// which printers get a copy and adds the copies to Print queue as the person
// on the page. This process never talks to a printer or to Print queue.
//
// The host decides who may call a route and then makes the call:
// view_resource on the instance for a read, operate_resource for a write.
// faults.go lists every code a route refuses with.
package main

import (
	"context"
	_ "embed"
	"fmt"
	"os"
	"os/signal"

	"github.com/prusa3d/prusa-connect/sdk/extension"
	"github.com/prusa3d/prusa-connect/sdk/routesapi"
	"github.com/prusa3d/prusa-connect/sdk/wire"
	"github.com/prusa3d/prusa-connect/sdk/wirerpc"
)

// What this child reports when the host asks it what it is. The name is the
// manifest's, and the host holds the two to each other.
const (
	name    = "dispatch"
	release = extension.Version("0.8.0")
)

// Settings is what an operator writes under this instance's config block.
type Settings struct {
	// RackOrder names the racks in the order printers are taken from them,
	// separated by commas. A semicolon parts the sides of the room. Empty
	// leaves the choice to the page.
	RackOrder string `json:"rack_order"`
	// ShelfSize is how many places make one shelf of a rack. Zero says a
	// rack is not split.
	ShelfSize int `json:"shelf_size"`
}

// openAPI is the fragment describing the route, with every path relative to
// the mount. The host holds it to routesapi.ParseFragment at launch and serves
// it rebased under the namespace, which is what cmd/generate-client-sdk reads
// to type this module's surface.
//
//go:embed openapi.json
var openAPI []byte

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "%s: %v\n", name, err)
		os.Exit(1)
	}
}

// run writes the handshake line and then serves frames until the host closes
// the channel.
func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	line, err := wire.Handshake{
		Protocol: wire.ProtocolMajor,
		MinMinor: wire.MinMinor,
		MaxMinor: wire.MaxMinor,
		Address:  wire.StdioAddress,
	}.Line()
	if err != nil {
		return fmt.Errorf("render the handshake: %w", err)
	}

	if _, err = os.Stdout.WriteString(line); err != nil {
		return fmt.Errorf("write the handshake: %w", err)
	}

	conn, err := wirerpc.NewConn(stdio{}, wirerpc.Options{
		Role:    wirerpc.RoleChild,
		Methods: methods(),
	})
	if err != nil {
		return fmt.Errorf("build the session: %w", err)
	}

	// The pid is here because the host's log is the only place a person sees
	// this process. Nothing on the wire carries it.
	fmt.Fprintf(os.Stderr, "%s %s is serving on stdio as pid %d\n", name, release, os.Getpid())

	if err = conn.Serve(ctx); err != nil {
		return fmt.Errorf("serve: %w", err)
	}

	return nil
}

// methods is the lifecycle set every child answers, plus the one call that
// carries this module's own HTTP surface.
func methods() wirerpc.Methods {
	return wirerpc.Methods{
		wirerpc.MethodInfo: func(context.Context, wirerpc.Call) (any, error) {
			return routesapi.Describe(
				wirerpc.Info{
					Name:     name,
					Version:  release,
					Contract: wirerpc.Contract,
					// Naming the call is what asks the host for the settings. A
					// module that names none is never configured.
					Serves: []wirerpc.Method{wirerpc.MethodConfigure},
				}, openAPI)
		},
		// The host says where the data directory is before the first request.
		wirerpc.MethodConfigure: wirerpc.ConfigureGranted(
			func(_ context.Context, held Settings, grants wirerpc.Grants) error {
				layout.Store(&Layout{
					RackSides: sidesOf(held.RackOrder),
					ShelfSize: max(0, held.ShelfSize),
				})

				if grants.Data == "" {
					// Every route then answers NO_DATA, which says how to fix it.
					fmt.Fprintf(os.Stderr, "%s was given no data directory and keeps no queue\n", name)

					return nil
				}

				store, err := OpenStore(grants.Data)
				if err != nil {
					return err
				}

				queueStore.Store(store)

				return nil
			}),
		wirerpc.MethodShutdown: func(context.Context, wirerpc.Call) (any, error) {
			fmt.Fprintf(os.Stderr, "%s was asked to stop\n", name)

			return nil, nil
		},
		routesapi.MethodServe: routesapi.Serve(routes()),
	}
}

// stdio is the pair the host handed over. Close shuts the reading half, which
// is what ends a session whose host has gone quiet.
type stdio struct{}

func (stdio) Read(p []byte) (int, error)  { return os.Stdin.Read(p) }
func (stdio) Write(p []byte) (int, error) { return os.Stdout.Write(p) }
func (stdio) Close() error                { return os.Stdin.Close() }
