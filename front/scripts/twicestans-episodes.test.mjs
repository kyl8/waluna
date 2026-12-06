import assert from "node:assert/strict";
import { test } from "node:test";
import source from "../../sources/anitsu.js";

test("Twicestans extracts the episode, not the season or the release hash", async (t) => {
  const root = "Animes/Tokyo Revengers/Temporada 1";
  const files = [
    "[Anitsu] Tokyo Revengers S01E05 [BD 1080p x265 Opus] [DUAL][F9A15216].mkv",
    "[Anitsu] Tokyo Revengers S01E02 [BD 1080p x265 Opus] [DUAL][69307213].mkv",
    "[Anitsu] Tokyo Revengers S01E02.5 [BD 1080p x265 Opus] [DUAL][696C933E].mkv",
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json(files.map((name) => ({
    name, path: `${root}/${name}`, type: "file",
  }))));
  const episodes = await source.getEpisodes({ path: root });
  assert.deepEqual(episodes.map((episode) => episode.number), [2, 2.5, 5]);
  assert.deepEqual(episodes.map((episode) => episode.season), [1, 1, 1]);
  assert.equal(episodes[0].path, `${root}/${files[1]}`);
});
