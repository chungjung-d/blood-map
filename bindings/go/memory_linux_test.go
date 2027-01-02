package bloodmap

import (
	"fmt"
	"os"
	"strings"
)

// mostMemory is the most memory there ever was, in KB. Getrusage goes on from what the process had that started this one.
func mostMemory() int {
	said, err := os.ReadFile("/proc/self/status")
	if err != nil {
		panic(err)
	}
	_, after, _ := strings.Cut(string(said), "VmHWM:")
	var most int
	if _, err := fmt.Sscan(after, &most); err != nil {
		panic(err)
	}
	return most
}
