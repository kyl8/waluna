package sources

import (
	"regexp"
	"strings"

	"waluna/tools/cosmetics-builder/internal/pack"
)

var trailingBundleRe = regexp.MustCompile(`(?i)\s+bundle$`)

// CleanCosmeticTitle removes redundant shop suffixes like trailing "Bundle"
// so items display cleanly and deduplicate with their non-bundle counterparts.
func CleanCosmeticTitle(name string) string {
	cleaned := strings.TrimSpace(pack.CleanDisplayName(name))
	stripped := strings.TrimSpace(trailingBundleRe.ReplaceAllString(cleaned, ""))
	if stripped != "" {
		return stripped
	}
	return cleaned
}

var countryNames = map[string]bool{
	"afghanistan": true, "albania": true, "algeria": true, "andorra": true, "angola": true,
	"argentina": true, "armenia": true, "australia": true, "austria": true, "azerbaijan": true,
	"bahamas": true, "bahrain": true, "bangladesh": true, "barbados": true, "belarus": true,
	"belgium": true, "belize": true, "benin": true, "bhutan": true, "bolivia": true,
	"bosnia": true, "botswana": true, "brazil": true, "brunei": true, "bulgaria": true,
	"cambodia": true, "cameroon": true, "canada": true, "chile": true, "china": true,
	"colombia": true, "costa rica": true, "croatia": true, "cuba": true, "cyprus": true,
	"czechia": true, "czech republic": true, "denmark": true, "dominican republic": true,
	"ecuador": true, "egypt": true, "el salvador": true, "england": true, "estonia": true,
	"ethiopia": true, "finland": true, "france": true, "georgia": true, "germany": true,
	"ghana": true, "greece": true, "guatemala": true, "haiti": true, "honduras": true,
	"hong kong": true, "hungary": true, "iceland": true, "india": true, "indonesia": true,
	"iran": true, "iraq": true, "ireland": true, "israel": true, "italy": true,
	"jamaica": true, "japan": true, "jordan": true, "kazakhstan": true, "kenya": true,
	"korea": true, "south korea": true, "kuwait": true, "latvia": true, "lebanon": true,
	"libya": true, "lithuania": true, "luxembourg": true, "malaysia": true, "malta": true,
	"mexico": true, "moldova": true, "monaco": true, "mongolia": true, "montenegro": true,
	"morocco": true, "myanmar": true, "nepal": true, "netherlands": true, "new zealand": true,
	"nicaragua": true, "nigeria": true, "north macedonia": true, "norway": true, "oman": true,
	"pakistan": true, "palestine": true, "panama": true, "paraguay": true, "peru": true,
	"philippines": true, "poland": true, "portugal": true, "puerto rico": true, "qatar": true,
	"romania": true, "russia": true, "saudi arabia": true, "scotland": true, "senegal": true,
	"serbia": true, "singapore": true, "slovakia": true, "slovenia": true, "south africa": true,
	"spain": true, "sri lanka": true, "sudan": true, "sweden": true, "switzerland": true,
	"syria": true, "taiwan": true, "tanzania": true, "thailand": true, "tunisia": true,
	"turkey": true, "turkiye": true, "ukraine": true, "united arab emirates": true,
	"united kingdom": true, "united states": true, "uruguay": true, "uzbekistan": true,
	"venezuela": true, "vietnam": true, "wales": true, "yemen": true, "zimbabwe": true,
}

var animeKeywords = []string{
	"anime", "manga", "chibi", "sakura", "kitsune", "kawaii", "katana", "shonen", "senpai",
	"oni", "yokai", "torii", "ramen", "miku", "hatsune", "all might", "deku", "bakugo", "todoroki",
	"akuma", "shoryuken", "hadouken", "ryu", "chun-li", "juri", "spirit blossom", "gojo",
	"naruto", "luffy", "goku", "frieren", "ghibli", "mecha", "samurai", "ninja", "shinobi",
	"boba", "matcha", "k-pop", "aespa", "idol", "otaku", "waifu", "senko", "neko", "nya",
	"inuyasha", "sailor", "magical girl", "mahou", "cyberpunk", "edgerunner", "evangelion",
	"chainsaw", "jujutsu", "demon slayer", "tanjiro", "nezuko", "zenitsu", "alastor", "hazbin",
	"helluva", "stolas", "lofi", "lo-fi", "tokyo", "shibuya", "kyoto", "bonsai", "koi",
	"origami", "lantern", "daruma", "maneki", "tengu", "hanami", "tsukimi", "fuji", "senzu",
	"sharingan", "kamehameha", "super saiyan", "bankai", "hollow mask", "titan", "levi",
	"spy x", "anya", "yor", "pikachu", "eevee", "kirby", "persona", "joker", "genshin",
	"honkai", "zenless", "billy kid", "miyabi", "ellen", "nicole", "anby", "bangboo",
}

var gamingKeywords = []string{
	"game", "gaming", "gamer", "pixel", "arcade", "8-bit", "8bit", "retro", "console",
	"controller", "joystick", "d-pad", "valorant", "jett", "reyna", "omen", "sage", "clove",
	"viper", "cypher", "killjoy", "yoru", "neon", "league of legends", "jinx", "vi ", "arcane",
	"ahri", "yasuo", "teemo", "poro", "minecraft", "creeper", "enderman", "zelda", "triforce",
	"mario", "luigi", "sonic", "pac-man", "pacman", "tetris", "portal", "aperture", "glados",
	"companion cube", "doom", "thor", "iron man", "spider-man", "spiderman", "venom", "loki",
	"deadpool", "wolverine", "avengers", "marvel", "star wars", "jedi", "sith", "lightsaber",
	"vader", "grogu", "mandalorian", "palworld", "hollow knight", "silksong", "celeste",
	"undertale", "deltarune", "sans", "hotline miami", "fallout", "vault", "destiny",
	"overwatch", "halo", "master chief", "witcher", "elden", "dark souls", "bloodborne",
	"bloodweb", "dead by daylight", "fortnite", "roblox", "among us", "street fighter",
	"mortal kombat", "tekken", "smash", "splatoon", "animal crossing", "stardew", "terraria",
	"cyber", "glitch", "hud", "matrix", "terminal", "hacker", "circuit", "quest", "dungeon",
	"boss", "loot", "xp", "level up", "gg", "afk", "fps", "rpg", "mmo", "esports",
	"dungeons", "d20", "dice", "baldur", "diablo", "warcraft", "hearthstone", "brawl",
	"clash", "candy crush", "sonic", "knuckles", "shadow the", "mega man", "castlevania",
	"final fantasy", "chocobo", "moogle", "kingdom hearts", "resident evil", "silent hill",
	"god of war", "kratos", "last of us", "cybertruck", "tron", "synthwave", "vaporwave",
	"transformer", "optimus", "bumblebee", "batman", "superman", "gotham", "dungeons",
	"squid game", "stranger things", "demogorgon", "hellfire", "dnd", "magic: the",
}

var cuteKeywords = []string{
	"cat", "kitty", "kitten", "meow", "purr", "paw", "neko", "calico", "tabby", "black cat",
	"bunny", "rabbit", "hop", "ears", "dog", "puppy", "doge", "shiba", "corgi", "poodle",
	"bear", "panda", "teddy", "koala", "raccoon", "fox", "wolf", "ferret", "otter", "seal",
	"frog", "toad", "duck", "ducky", "goose", "penguin", "chick", "owl", "hamster", "mouse",
	"capybara", "axolotl", "shark", "whale", "dolphin", "jellyfish", "octopus", "slime",
	"plush", "plushie", "cute", "cozy", "comfy", "sleepy", "nap", "snuggle", "cuddle",
	"heart", "hearts", "love", "cupid", "valentine", "kiss", "hug", "blush", "sweet",
	"pastel", "bubblegum", "cotton candy", "candy", "cupcake", "cake", "cookie", "donut",
	"strawberry", "peach", "cherry", "berry", "milk", "tea", "coffee", "toast", "pancake",
	"ribbon", "bow", "bows", "lace", "pearl", "sparkle", "glitter", "pink", "fluffy",
	"unicorn", "alpaca", "llama", "sheep", "lamb", "deer", "fawn", "squirrel", "hedgehog",
	"bee", "bumblebee", "ladybug", "snail", "dino", "dinosaur", "rawr", "snoopy", "sanrio",
	"hello kitty", "kuromi", "cinnamoroll", "pompompurin", "melody", "pochacco", "gudetama",
	"pusheen", "molang", "rilakkuma", "tamagotchi", "wumpus", "clyde", "cap", "beanie",
}

var natureKeywords = []string{
	"autumn", "fall", "foliage", "spring", "summer", "winter", "season", "solstice",
	"flower", "floral", "blossom", "bloom", "petal", "rose", "tulip", "daisy", "lily",
	"sunflower", "orchid", "lavender", "clover", "ivy", "fern", "moss", "vine", "vines",
	"leaf", "leaves", "branch", "tree", "forest", "woods", "grove", "meadow", "garden",
	"jungle", "bamboo", "palm", "cactus", "succulent", "mushroom", "fungi", "toadstool",
	"ocean", "sea", "wave", "waves", "tide", "coral", "reef", "shell", "beach", "island",
	"water", "ripple", "ripples", "pond", "river", "lake", "waterfall", "rain", "raindrop",
	"drizzle", "puddle", "umbrella", "cloud", "clouds", "sky", "skies", "sunset", "sunrise",
	"dawn", "dusk", "horizon", "sun", "sunny", "sunshine", "rainbow", "breeze", "wind",
	"snow", "snowflake", "frost", "icicle", "arctic", "glacier", "mountain", "valley",
	"desert", "canyon", "volcano", "butterfly", "butterflies", "moth", "dragonfly", "firefly",
	"fireflies", "beetle", "bug", "bugs", "bird", "robin", "crow", "raven", "sparrow",
	"swan", "flamingo", "peacock", "feather", "feathers", "earth", "terra", "botanical",
	"herb", "clove", "mint", "sage", "acorn", "pinecone", "evergreen", "willow", "maple",
}

var fantasyKeywords = []string{
	"galaxy", "galactic", "cosmic", "cosmos", "space", "nebula", "star", "stars", "starlight",
	"stardust", "constellation", "astro", "astral", "zodiac", "aries", "taurus", "gemini",
	"cancer", "leo", "virgo", "libra", "scorpio", "sagittarius", "capricorn", "aquarius",
	"pisces", "moon", "lunar", "eclipse", "crescent", "planet", "saturn", "comet", "meteor",
	"aurora", "supernova", "black hole", "void", "abyss", "dimension", "rift", "portal",
	"magic", "magical", "mystic", "arcane", "spell", "witch", "wizard", "sorcerer", "alchemy",
	"potion", "cauldron", "tarot", "rune", "runes", "sigil", "ritual", "crystal", "gem",
	"diamond", "amethyst", "emerald", "ruby", "sapphire", "opal", "prism", "holo", "holographic",
	"iridescent", "aura", "glow", "neon", "laser", "plasma", "electric", "lightning", "thunder",
	"storm", "tempest", "fire", "flame", "flames", "inferno", "ember", "ash", "phoenix",
	"dragon", "wyvern", "griffin", "hydra", "kraken", "mermaid", "siren", "fairy", "fae",
	"elf", "angel", "angelic", "halo", "wings", "seraph", "cherub", "valkyrie", "divine",
	"celestial", "ethereal", "heaven", "devil", "demon", "demonic", "horns", "hell", "underworld",
	"skull", "skulls", "bones", "skeleton", "reaper", "ghost", "phantom", "spirit", "wisp",
	"haunted", "spooky", "halloween", "pumpkin", "bat", "bats", "vampire", "fangs", "gothic",
	"goth", "dark", "shadow", "nightmare", "midnight", "blood", "crimson", "obsidian",
	"crown", "royal", "king", "queen", "knight", "sword", "blade", "shield", "armor",
	"chain", "chains", "rose gold", "gold", "golden", "silver", "chrome", "metallic",
	"2035", "2077", "future", "futuristic", "sci-fi", "scifi", "alien", "ufo", "robot", "mech",
	"hologram", "cyber", "vapor", "glitch", "static", "tv", "crt",
}

func isWordChar(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9')
}

func containsWholeWord(lower, needle string) bool {
	if needle == "" {
		return false
	}
	start := 0
	for {
		idx := strings.Index(lower[start:], needle)
		if idx < 0 {
			return false
		}
		abs := start + idx
		leftOK := abs == 0 || !isWordChar(lower[abs-1])
		end := abs + len(needle)
		rightOK := end == len(lower) || !isWordChar(lower[end])
		if leftOK && rightOK {
			return true
		}
		start = abs + 1
	}
}

func matchesAny(lower string, words []string) bool {
	for _, w := range words {
		trimmed := strings.TrimSpace(w)
		if trimmed == "" {
			continue
		}
		if containsWholeWord(lower, trimmed) {
			return true
		}
	}
	return false
}

// ClassifyCosmeticCategory maps an item into clean, intuitive user-facing categories:
//   - Decorations: anime | jogos | fantasia | fofo | natureza | outros
//   - Nameplates:  fantasia | natureza | jogos | fofo | bandeiras | outros
func ClassifyCosmeticCategory(itemType, name, source string) string {
	clean := strings.ToLower(strings.TrimSpace(CleanCosmeticTitle(name)))
	// Strip parenthetical variants when checking exact country names, e.g. "Brazil (Flag)"
	base := clean
	if idx := strings.IndexByte(base, '('); idx > 0 {
		base = strings.TrimSpace(base[:idx])
	}

	if itemType == pack.TypeNameplate {
		if countryNames[base] || strings.Contains(clean, "flag") {
			return "bandeiras"
		}
		if matchesAny(clean, gamingKeywords) {
			return "jogos"
		}
		if matchesAny(clean, cuteKeywords) {
			return "fofo"
		}
		if matchesAny(clean, natureKeywords) {
			return "natureza"
		}
		if matchesAny(clean, fantasyKeywords) {
			return "fantasia"
		}
		return "outros"
	}

	// Decorations
	if strings.EqualFold(source, "hayanaga") || matchesAny(clean, animeKeywords) {
		return "anime"
	}
	if matchesAny(clean, gamingKeywords) {
		return "jogos"
	}
	if matchesAny(clean, cuteKeywords) {
		return "fofo"
	}
	if matchesAny(clean, natureKeywords) {
		return "natureza"
	}
	if matchesAny(clean, fantasyKeywords) {
		return "fantasia"
	}
	return "outros"
}
