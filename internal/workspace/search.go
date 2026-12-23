package workspace

import (
	"bufio"
	"bytes"
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxFiles   = 50000
	maxMatches = 500
)

type Match struct {
	Path string `json:"path"`
	Line int    `json:"line"` // 1-based
	Col  int    `json:"col"`  // 0-based, in UTF-16 units as the editor counts
	Len  int    `json:"len"`
	Text string `json:"text"`
}

// Walk lists files under root, skipping dependency and build folders.
func Walk(ctx context.Context, root string) []string {
	var out []string
	filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil || len(out) >= maxFiles {
			return filepath.SkipAll
		}
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if p != root && skipDirs[d.Name()] {
				return filepath.SkipDir
			}
			return nil
		}
		if d.Type().IsRegular() {
			if rel, err := filepath.Rel(root, p); err == nil {
				out = append(out, filepath.ToSlash(rel))
			}
		}
		return nil
	})
	return out
}

func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		n++
		if r > 0xFFFF {
			n++
		}
	}
	return n
}

// indexFold is a case-insensitive strings.Index that returns byte offsets in s.
func indexFold(s, lowerQuery string) (start, end int) {
	for i := range s {
		j := i
		ok := true
		for _, q := range lowerQuery {
			if j >= len(s) {
				ok = false
				break
			}
			r, size := utf8.DecodeRuneInString(s[j:])
			if unicode.ToLower(r) != q {
				ok = false
				break
			}
			j += size
		}
		if ok {
			return i, j
		}
	}
	return -1, -1
}

// Search finds a case-insensitive literal string in the given files.
func Search(ctx context.Context, root string, files []string, query string) []Match {
	out := []Match{}
	if query == "" {
		return out
	}
	q := strings.Map(unicode.ToLower, query)
	for _, rel := range files {
		if ctx.Err() != nil || len(out) >= maxMatches {
			break
		}
		abs := filepath.Join(root, filepath.FromSlash(rel))
		st, err := os.Lstat(abs)
		if err != nil || !st.Mode().IsRegular() || st.Size() > 1<<20 {
			continue
		}
		data, err := os.ReadFile(abs)
		if err != nil || !IsText(data) {
			continue
		}
		sc := bufio.NewScanner(bytes.NewReader(data))
		sc.Buffer(make([]byte, 64<<10), 2<<20)
		for n := 1; sc.Scan() && len(out) < maxMatches; n++ {
			line := sc.Text()
			a, b := indexFold(line, q)
			if a < 0 {
				continue
			}
			// Keep a short preview around the match.
			from := max(0, a-60)
			for from > 0 && !utf8.RuneStart(line[from]) {
				from--
			}
			to := min(len(line), b+140)
			for to < len(line) && !utf8.RuneStart(line[to]) {
				to++
			}
			out = append(out, Match{
				Path: rel, Line: n,
				Col: utf16Len(line[:a]), Len: utf16Len(line[a:b]),
				Text: strings.TrimLeft(line[from:to], " \t"),
			})
		}
	}
	return out
}
