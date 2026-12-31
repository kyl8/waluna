package backup

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"waluna/tools/cosmetics-builder/internal/pack"
)

// ChecksumEntry maps an upstream asset URL to its verified local mirrored copy.
type ChecksumEntry struct {
	URL       string `json:"url"`
	SHA256    string `json:"sha256"`
	LocalPath string `json:"localPath"`
	SizeBytes int64  `json:"sizeBytes"`
	UpdatedAt string `json:"updatedAt"`
}

// Manager persists timestamped upstream catalog snapshots and URL -> SHA-256 resume indexes.
type Manager struct {
	Dir           string
	SnapshotsDir  string
	ChecksumsPath string

	mu        sync.Mutex
	checksums map[string]ChecksumEntry
	dirty     bool
}

// Load initializes a backup manager for backupDir, loading existing checksums.json if present.
func Load(backupDir string) (*Manager, error) {
	dir := strings.TrimSpace(backupDir)
	if dir == "" {
		return nil, nil
	}
	snapshotsDir := filepath.Join(dir, "snapshots")
	if err := os.MkdirAll(snapshotsDir, 0o755); err != nil {
		return nil, err
	}
	m := &Manager{
		Dir:           dir,
		SnapshotsDir:  snapshotsDir,
		ChecksumsPath: filepath.Join(dir, "checksums.json"),
		checksums:     make(map[string]ChecksumEntry),
	}
	if data, err := os.ReadFile(m.ChecksumsPath); err == nil && len(data) > 0 {
		var loaded map[string]ChecksumEntry
		if jerr := json.Unmarshal(data, &loaded); jerr == nil && loaded != nil {
			m.checksums = loaded
		}
	}
	return m, nil
}

// SaveSnapshot archives a raw upstream catalog/manifest with today's UTC date:
// <backupDir>/snapshots/<sourceID>_YYYY-MM-DD.json.
func (m *Manager) SaveSnapshot(sourceID string, raw []byte) (string, error) {
	if m == nil || len(raw) == 0 {
		return "", nil
	}
	safeSource := pack.Slugify(sourceID)
	date := time.Now().UTC().Format("2006-01-02")
	name := fmt.Sprintf("%s_%s.json", safeSource, date)
	target := filepath.Join(m.SnapshotsDir, name)
	if err := os.MkdirAll(m.SnapshotsDir, 0o755); err != nil {
		return "", err
	}
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return target, nil
}

// LatestSnapshot returns the newest archived snapshot for sourceID (if any).
func (m *Manager) LatestSnapshot(sourceID string) ([]byte, string, bool) {
	if m == nil {
		return nil, "", false
	}
	safeSource := pack.Slugify(sourceID)
	entries, err := os.ReadDir(m.SnapshotsDir)
	if err != nil {
		return nil, "", false
	}
	prefix := safeSource + "_"
	var matches []string
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if strings.HasPrefix(name, prefix) && strings.HasSuffix(name, ".json") {
			matches = append(matches, name)
		}
	}
	if len(matches) == 0 {
		return nil, "", false
	}
	sort.Strings(matches)
	latest := filepath.Join(m.SnapshotsDir, matches[len(matches)-1])
	data, err := os.ReadFile(latest)
	if err != nil || len(data) == 0 {
		return nil, "", false
	}
	return data, latest, true
}

// LookupResume checks if url was already mirrored and its local file matches the stored SHA-256.
// It checks both outputDir/<localPath> and <backupDir>/blobs/<sha256> (if present).
func (m *Manager) LookupResume(rawURL, outputDir string) ([]byte, *ChecksumEntry, bool) {
	if m == nil || strings.TrimSpace(rawURL) == "" {
		return nil, nil, false
	}
	m.mu.Lock()
	entry, ok := m.checksums[rawURL]
	m.mu.Unlock()
	if !ok || entry.SHA256 == "" || entry.LocalPath == "" {
		return nil, nil, false
	}

	candidates := []string{}
	if filepath.IsAbs(entry.LocalPath) {
		candidates = append(candidates, entry.LocalPath)
	} else {
		if outputDir != "" {
			candidates = append(candidates, filepath.Join(outputDir, filepath.FromSlash(entry.LocalPath)))
		}
		candidates = append(candidates, filepath.Join(m.Dir, filepath.FromSlash(entry.LocalPath)))
	}

	for _, p := range candidates {
		data, err := os.ReadFile(p)
		if err != nil || len(data) == 0 {
			continue
		}
		sum := sha256.Sum256(data)
		if hex.EncodeToString(sum[:]) == entry.SHA256 {
			copied := entry
			return data, &copied, true
		}
	}
	return nil, nil, false
}

// Record stores or updates a URL -> SHA-256 + local path mapping.
func (m *Manager) Record(rawURL, sha256Hex, relLocalPath string, sizeBytes int64) {
	if m == nil || strings.TrimSpace(rawURL) == "" || sha256Hex == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.checksums[rawURL] = ChecksumEntry{
		URL:       rawURL,
		SHA256:    sha256Hex,
		LocalPath: filepath.ToSlash(relLocalPath),
		SizeBytes: sizeBytes,
		UpdatedAt: time.Now().UTC().Format(time.RFC3339),
	}
	m.dirty = true
}

// Flush writes checksums.json atomically if modified.
func (m *Manager) Flush() error {
	if m == nil {
		return nil
	}
	m.mu.Lock()
	if !m.dirty && len(m.checksums) == 0 {
		m.mu.Unlock()
		return nil
	}
	data, err := json.MarshalIndent(m.checksums, "", "  ")
	m.dirty = false
	m.mu.Unlock()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(m.Dir, 0o755); err != nil {
		return err
	}
	tmp := m.ChecksumsPath + ".tmp"
	if err := os.WriteFile(tmp, append(data, '\n'), 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, m.ChecksumsPath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// VerifyReport summarizes --verify-backup integrity checks against pack.json.
type VerifyReport struct {
	PackPath       string
	ItemsChecked   int
	FilesChecked   int
	MissingFiles   []string
	CorruptedFiles []string
}

func (r *VerifyReport) OK() bool {
	return len(r.MissingFiles) == 0 && len(r.CorruptedFiles) == 0
}

// VerifyOutput validates every local asset file referenced by <outputDir>/pack.json
// against recorded SHA-256 hashes (including decoration/nameplate files and profile effect layers).
func VerifyOutput(outputDir string) (*VerifyReport, error) {
	packPath := filepath.Join(outputDir, "pack.json")
	raw, err := os.ReadFile(packPath)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", packPath, err)
	}
	var p pack.Pack
	if err := json.Unmarshal(raw, &p); err != nil {
		return nil, fmt.Errorf("parse %s: %w", packPath, err)
	}

	rep := &VerifyReport{
		PackPath:     packPath,
		ItemsChecked: len(p.Items),
	}

	checkFile := func(relPath, expectedSHA string) {
		rel := strings.TrimSpace(relPath)
		if rel == "" || strings.HasPrefix(rel, "http://") || strings.HasPrefix(rel, "https://") {
			return
		}
		rep.FilesChecked++
		full := filepath.Join(outputDir, filepath.FromSlash(rel))
		data, err := os.ReadFile(full)
		if err != nil {
			rep.MissingFiles = append(rep.MissingFiles, rel)
			return
		}
		if expectedSHA != "" {
			sum := sha256.Sum256(data)
			got := hex.EncodeToString(sum[:])
			if !strings.EqualFold(got, expectedSHA) {
				rep.CorruptedFiles = append(rep.CorruptedFiles, fmt.Sprintf("%s (expected %s, got %s)", rel, expectedSHA[:min(12, len(expectedSHA))], got[:12]))
			}
		}
	}

	for _, item := range p.Items {
		if item.Type == pack.TypeProfileEffect {
			// Verify static/reduced frames exist and each layer matches its recorded sha256.
			checkFile(item.StaticURL, "")
			checkFile(item.FallbackStaticURL, "")
			checkFile(item.ReducedMotionURL, "")
			checkFile(item.FallbackReducedMotionURL, "")

			layerHashes := make([]string, 0, len(item.Layers))
			for _, layer := range item.Layers {
				if isLocalRel(layer.URL) {
					checkFile(layer.URL, layer.SHA256)
				} else if isLocalRel(layer.FallbackURL) {
					checkFile(layer.FallbackURL, layer.SHA256)
				}
				if layer.SHA256 != "" {
					layerHashes = append(layerHashes, layer.SHA256)
				}
			}
			// If item has local layers with hashes and a composite sha256, verify composite match.
			if len(layerHashes) > 0 && item.SHA256 != "" {
				comp := sha256.Sum256([]byte(strings.Join(layerHashes, ":")))
				gotComp := hex.EncodeToString(comp[:])
				if !strings.EqualFold(gotComp, item.SHA256) {
					rep.CorruptedFiles = append(rep.CorruptedFiles, fmt.Sprintf("profile_effect:%s composite hash mismatch", item.ID))
				}
			}
			continue
		}

		// Decoration or Nameplate: primary local file (or local fallback) must match item.SHA256.
		if isLocalRel(item.URL) {
			checkFile(item.URL, item.SHA256)
		} else if isLocalRel(item.FallbackURL) {
			checkFile(item.FallbackURL, item.SHA256)
		}
		checkFile(item.StaticURL, "")
		checkFile(item.FallbackStaticURL, "")
	}

	return rep, nil
}

func isLocalRel(u string) bool {
	trimmed := strings.TrimSpace(u)
	return trimmed != "" && !strings.HasPrefix(trimmed, "http://") && !strings.HasPrefix(trimmed, "https://")
}
