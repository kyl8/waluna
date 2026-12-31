package backup

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"

	"waluna/tools/cosmetics-builder/internal/pack"
)

func TestSnapshotAndResumeAndVerifyBackup(t *testing.T) {
	tmp := t.TempDir()
	backupDir := filepath.Join(tmp, "backup")
	outDir := filepath.Join(tmp, "dist")

	mgr, err := Load(backupDir)
	if err != nil {
		t.Fatalf("Load backup manager: %v", err)
	}

	snapPath, err := mgr.SaveSnapshot("3limssmile", []byte(`{"decorations":[]}`))
	if err != nil || snapPath == "" {
		t.Fatalf("SaveSnapshot failed: %v", err)
	}
	gotSnap, gotPath, ok := mgr.LatestSnapshot("3limssmile")
	if !ok || gotPath != snapPath || string(gotSnap) != `{"decorations":[]}` {
		t.Fatalf("LatestSnapshot mismatch: ok=%v path=%q data=%q", ok, gotPath, string(gotSnap))
	}

	// Write mirrored asset files and test checksums.json resume + VerifyOutput
	decRel := "assets/decorations/star-123456.png"
	layerRel := "assets/profile_effects/sakura-abcdef/layer_0.png"
	staticRel := "assets/profile_effects/sakura-abcdef/static.png"
	decBytes := []byte("fake-decoration-bytes")
	layerBytes := []byte("fake-layer-bytes")
	staticBytes := []byte("fake-static-bytes")

	for rel, data := range map[string][]byte{
		decRel:    decBytes,
		layerRel:  layerBytes,
		staticRel: staticBytes,
	} {
		full := filepath.Join(outDir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}

	decSum := sha256Hex(decBytes)
	layerSum := sha256Hex(layerBytes)
	compSum := sha256Hex([]byte(layerSum))

	mgr.Record("https://cdn.example/star.png", decSum, decRel, int64(len(decBytes)))
	if err := mgr.Flush(); err != nil {
		t.Fatalf("Flush failed: %v", err)
	}

	reloaded, err := Load(backupDir)
	if err != nil {
		t.Fatalf("reload failed: %v", err)
	}
	resumed, entry, hit := reloaded.LookupResume("https://cdn.example/star.png", outDir)
	if !hit || entry.SHA256 != decSum || string(resumed) != string(decBytes) {
		t.Fatalf("LookupResume expected cache hit, got hit=%v", hit)
	}

	_, err = pack.WriteJSON(outDir, &pack.Pack{
		ID:      "test",
		Name:    "Test",
		Version: "1.0.0",
		Items: []pack.Item{
			{
				ID:     "star-123456",
				Type:   pack.TypeDecoration,
				Name:   "Star",
				URL:    decRel,
				SHA256: decSum,
			},
			{
				ID:        "sakura-abcdef",
				Type:      pack.TypeProfileEffect,
				Name:      "Sakura",
				StaticURL: staticRel,
				Layers: []pack.EffectLayer{{
					URL:        layerRel,
					ZOrder:     1,
					DurationMs: 2500,
					Loop:       true,
					SHA256:     layerSum,
				}},
				SHA256: compSum,
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	rep, err := VerifyOutput(outDir)
	if err != nil {
		t.Fatalf("VerifyOutput failed: %v", err)
	}
	if !rep.OK() || rep.FilesChecked != 3 {
		t.Fatalf("expected clean verify of 3 files, got %+v", rep)
	}

	// Corrupt one file and ensure VerifyOutput catches it
	if err := os.WriteFile(filepath.Join(outDir, filepath.FromSlash(layerRel)), []byte("corrupted!"), 0o644); err != nil {
		t.Fatal(err)
	}
	corruptRep, err := VerifyOutput(outDir)
	if err != nil {
		t.Fatalf("VerifyOutput on corrupted file errored: %v", err)
	}
	if corruptRep.OK() || len(corruptRep.CorruptedFiles) == 0 {
		t.Fatalf("expected corrupted file detection, got %+v", corruptRep)
	}
}

func sha256Hex(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}
