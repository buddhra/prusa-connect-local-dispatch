module github.com/buddhra/prusa-connect-local-dispatch

go 1.26.11

require github.com/prusa3d/prusa-connect/sdk v0.0.0

// The sdk is built from the checkout scripts/setup-checkout.sh puts at
// .prusa-connect, at the commit PRUSA_CONNECT_REF names.
replace github.com/prusa3d/prusa-connect/sdk => ./.prusa-connect/sdk
