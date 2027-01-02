package bloodmap

import (
	"syscall"
	"unsafe"
)

// mostMemory is the most memory there ever was, in KB.
func mostMemory() int {
	var use struct { // PROCESS_MEMORY_COUNTERS
		size, faults uint32
		peak         uintptr
		_            [7]uintptr
	}
	use.size = uint32(unsafe.Sizeof(use))
	self, err := syscall.GetCurrentProcess()
	if err != nil {
		panic(err)
	}
	ask := syscall.NewLazyDLL("kernel32.dll").NewProc("K32GetProcessMemoryInfo")
	if ok, _, err := ask.Call(uintptr(self), uintptr(unsafe.Pointer(&use)), uintptr(use.size)); ok == 0 {
		panic(err)
	}
	return int(use.peak / 1024)
}
