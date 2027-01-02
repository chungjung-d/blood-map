package bloodmap

import "syscall"

// mostMemory is the most memory there ever was, in KB.
func mostMemory() int {
	var use syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &use); err != nil {
		panic(err)
	}
	return int(use.Maxrss / 1024)
}
