package sources

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"waluna/tools/cosmetics-builder/internal/pack"
)

const sampleThreeLimsCatalogJS = `/* Discord collectibles catalog captured 2026-11-19 (collectibles-categories/v2) */
window.DISCORD_CATALOG={"categories":["Anime PL","Natura PL"],"categoriesEn":["Anime","Nature"],"decorations":[{"s":"1001","n":"Sakura PL","ne":"Sakura Halo","a":"a_0c0eeb351ae2cf48c6e1eee2cae49d40","l":"Sakura ring","c":0}],"effects":[{"s":"2001","n":"Płatki PL","ne":"Sakura Petals","t":"https://cdn.discordapp.com/media/v1/collectibles-shop/thumb1","r":"https://cdn.discordapp.com/media/v1/collectibles-shop/reduced1","c":0,"e":[["https://cdn.discordapp.com/media/v1/collectibles-shop/layer0",0,2800,0,0,1,[]],["https://cdn.discordapp.com/media/v1/collectibles-shop/layer1",1,4000,2400,0,2,[]]]}],"nameplates":[{"s":"3001","n":"Kwiaty PL","ne":"Cherry Blossoms","a":"nameplates/cherry_blossoms/123/","p":"bubble_gum","l":"Pink petals","c":1}]};
`

func TestParseThreeLimsCatalogExtractsAllTypes(t *testing.T) {
	sc := SourceConfig{ID: "3limssmile", Type: "3limssmile", Priority: 3}
	items, snapJSON, dec, np, eff, err := ParseThreeLimsCatalog([]byte(sampleThreeLimsCatalogJS), sc, 288)
	if err != nil {
		t.Fatalf("ParseThreeLimsCatalog failed: %v", err)
	}
	if len(snapJSON) == 0 || snapJSON[0] != '{' {
		t.Fatalf("expected clean JSON snapshot, got %q", string(snapJSON))
	}
	if dec != 1 || np != 1 || eff != 1 || len(items) != 3 {
		t.Fatalf("expected 1 dec, 1 np, 1 eff (3 total), got dec=%d np=%d eff=%d total=%d", dec, np, eff, len(items))
	}

	var gotDec, gotEff, gotNP *DiscoveredItem
	for i := range items {
		switch items[i].Type {
		case pack.TypeDecoration:
			gotDec = &items[i]
		case pack.TypeProfileEffect:
			gotEff = &items[i]
		case pack.TypeNameplate:
			gotNP = &items[i]
		}
	}

	if gotDec == nil || gotDec.Name != "Sakura Halo" || !strings.Contains(gotDec.RemoteURL, "passthrough=true") {
		t.Fatalf("unexpected decoration: %+v", gotDec)
	}
	if !strings.Contains(gotDec.StaticURL, "passthrough=false") {
		t.Fatalf("expected static passthrough=false URL, got %q", gotDec.StaticURL)
	}

	if gotEff == nil || gotEff.Name != "Sakura Petals" || len(gotEff.Layers) != 2 {
		t.Fatalf("unexpected profile effect: %+v", gotEff)
	}
	if gotEff.Layers[0].Loop || gotEff.Layers[0].Position != "intro" || gotEff.Layers[0].DurationMs != 2800 {
		t.Fatalf("unexpected layer 0: %+v", gotEff.Layers[0])
	}
	if !gotEff.Layers[1].Loop || gotEff.Layers[1].Position != "loop" || gotEff.Layers[1].StartMs != 2400 {
		t.Fatalf("unexpected layer 1: %+v", gotEff.Layers[1])
	}

	if gotNP == nil || gotNP.Name != "Cherry Blossoms" || gotNP.PaletteColor != "#f472b6" {
		t.Fatalf("unexpected nameplate: %+v", gotNP)
	}
}

func TestParseDiscordCollectiblesV2CaptureFormat(t *testing.T) {
	captureJSON := `{
		"grab": {
			"https://discord.com/api/v9/collectibles-categories/v2": "{\"categories\":[{\"name\":\"Anime\",\"products\":[{\"name\":\"Sakura Bundle\",\"type\":1000,\"bundled_products\":[{\"sku_id\":\"10\",\"name\":\"Sakura Ring\"}],\"items\":[{\"sku_id\":\"10\",\"type\":0,\"asset\":\"a_11111111111111111111111111111111\"},{\"sku_id\":\"20\",\"type\":1,\"title\":\"Sakura Storm\",\"thumbnailPreviewSrc\":\"https://cdn.example/t.png\",\"reducedMotionSrc\":\"https://cdn.example/r.png\",\"effects\":[{\"src\":\"https://cdn.example/l0.png\",\"loop\":false,\"duration\":2000,\"start\":0,\"loopDelay\":0,\"zIndex\":1},{\"src\":\"https://cdn.example/l1.png\",\"loop\":true,\"duration\":4000,\"start\":1800,\"loopDelay\":0,\"zIndex\":2}]},{\"sku_id\":\"30\",\"type\":2,\"asset\":\"nameplates/sakura/1/\",\"palette\":\"teal\"}]}]}]}"
		}
	}`
	sc := SourceConfig{ID: "discord-capture", Type: "discord-capture", Priority: 3}
	items, snapJSON, dec, np, eff, err := ParseDiscordCollectiblesV2([]byte(captureJSON), sc, 288)
	if err != nil {
		t.Fatalf("ParseDiscordCollectiblesV2 failed: %v", err)
	}
	if len(snapJSON) == 0 || dec != 1 || eff != 1 || np != 1 || len(items) != 3 {
		t.Fatalf("unexpected capture parse: dec=%d eff=%d np=%d total=%d", dec, eff, np, len(items))
	}
}

func TestThreeLimsFallsBackToOfflineSnapshotWhenUpstreamDown(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "repo down", http.StatusNotFound)
	}))
	defer srv.Close()

	client := NewClient()
	client.FallbackSnapshot = func(sourceID string) ([]byte, string, bool) {
		if sourceID == "3limssmile" {
			return []byte(sampleThreeLimsCatalogJS), "/backup/snapshots/3limssmile_2026-12-30.json", true
		}
		return nil, "", false
	}

	items, rep := client.Discover(context.Background(), SourceConfig{
		ID:       "3limssmile",
		Type:     "3limssmile",
		Priority: 3,
		URL:      srv.URL + "/catalog.js",
	}, 288)
	if rep.Status != "ok" || len(items) != 3 || !strings.Contains(rep.Note, "offline backup snapshot") {
		t.Fatalf("expected offline snapshot fallback, got status=%q items=%d note=%q", rep.Status, len(items), rep.Note)
	}
}
