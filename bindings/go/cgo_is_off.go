//go:build !cgo

package bloodmap

// Alone in the package then, so that the compiler says this and nothing else.
var _ = this_module_needs_cgo_and_a_C_compiler_set_CGO_ENABLED_to_1
