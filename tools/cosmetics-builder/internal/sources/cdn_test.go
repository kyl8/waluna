package sources

import "testing"

func TestNormalizeDiscordPresetURL(t *testing.T) {
	cases := []struct {
		in   string
		size int
		want string
	}{
		{
			in:   "https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png",
			size: 288,
			want: "https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png?passthrough=true&size=300",
		},
		{
			in:   "https://cdn.discordapp.com/avatar-decoration-presets/a_a554c2bda1a3b52d4879c3fc3005163b.webp?size=96&passthrough=false",
			size: 288,
			want: "https://cdn.discordapp.com/avatar-decoration-presets/a_a554c2bda1a3b52d4879c3fc3005163b.png?passthrough=true&size=300",
		},
		{
			in:   "https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png",
			size: 240,
			want: "https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png?passthrough=true&size=240",
		},
		{
			in:   "https://ugc.decor.fieryflames.dev/fa27a98f9e79f31e12b972753feab7e4.png",
			size: 288,
			want: "https://ugc.decor.fieryflames.dev/fa27a98f9e79f31e12b972753feab7e4.png",
		},
	}

	for _, tc := range cases {
		got := NormalizeDiscordPresetURL(tc.in, tc.size)
		if got != tc.want {
			t.Errorf("NormalizeDiscordPresetURL(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestDiscordStaticPresetURLAndHashExtraction(t *testing.T) {
	cdnURL := "https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png?passthrough=true&size=300"
	gotStatic := DiscordStaticPresetURL(cdnURL, 288)
	wantStatic := "https://cdn.discordapp.com/avatar-decoration-presets/a_0c0eeb351ae2cf48c6e1eee2cae49d40.png?passthrough=false&size=300"
	if gotStatic != wantStatic {
		t.Fatalf("DiscordStaticPresetURL = %q, want %q", gotStatic, wantStatic)
	}
	if non := DiscordStaticPresetURL("https://ugc.decor.fieryflames.dev/fa27a98f9e79f31e12b972753feab7e4.png", 288); non != "" {
		t.Fatalf("expected empty static url for non-discord CDN, got %q", non)
	}
	if h := ExtractDiscordPresetHash(cdnURL); h != "a_0c0eeb351ae2cf48c6e1eee2cae49d40" {
		t.Fatalf("ExtractDiscordPresetHash(cdn) = %q", h)
	}
	julesURL := "https://raw.githubusercontent.com/JulesZYTB/discord-collectibles-downloader/main/discord_collectibles/Avatar_Decorations/A%20Real%20Fungi/Animated/A%20Real%20Fungi_a_d34c0f51a48472baf6d63a84a9117f7f.png"
	if h := ExtractDiscordPresetHash(julesURL); h != "a_d34c0f51a48472baf6d63a84a9117f7f" {
		t.Fatalf("ExtractDiscordPresetHash(jules) = %q", h)
	}
}
