// go_pclntab_lookup lists function addresses retained in a stripped Go ELF.
//
// Usage: go run tools/go_pclntab_lookup.go <ELF> <name-substring> [max-results]
// It reads only the supplied file and emits metadata, without executing it.
package main

import (
	"debug/elf"
	"debug/gosym"
	"fmt"
	"os"
	"strconv"
	"strings"
)

func main() {
	if len(os.Args) < 3 || len(os.Args) > 4 || os.Args[2] == "" {
		fmt.Fprintln(os.Stderr, "usage: go_pclntab_lookup <ELF> <name-substring> [max-results]")
		os.Exit(2)
	}
	limit := 200
	if len(os.Args) == 4 {
		parsed, err := strconv.Atoi(os.Args[3])
		if err != nil || parsed < 1 || parsed > 1000 {
			fmt.Fprintln(os.Stderr, "max-results must be 1..1000")
			os.Exit(2)
		}
		limit = parsed
	}
	f, err := elf.Open(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer f.Close()
	pcln := f.Section(".gopclntab")
	text := f.Section(".text")
	if pcln == nil || text == nil {
		fmt.Fprintln(os.Stderr, "ELF lacks .gopclntab or .text")
		os.Exit(1)
	}
	data, err := pcln.Data()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	table, err := gosym.NewTable(nil, gosym.NewLineTable(data, text.Addr))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	count := 0
	for _, fn := range table.Funcs {
		if !strings.Contains(fn.Name, os.Args[2]) {
			continue
		}
		fmt.Printf("%#x %#x %s\n", fn.Entry, fn.End, fn.Name)
		count++
		if count >= limit {
			break
		}
	}
	if count == 0 {
		fmt.Fprintln(os.Stderr, "no matching functions")
		os.Exit(1)
	}
}
