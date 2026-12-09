const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { audioTarget, mediaSourceName, mediaCommand, mediaSources, validMediaSource } = require("../src/audio-target");

test("known players map to their process", () => {
  assert.strictEqual(audioTarget("Spotify.exe"), "Spotify");
  assert.strictEqual(audioTarget("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "Spotify");
  assert.strictEqual(audioTarget("Chrome"), "chrome");
  assert.strictEqual(audioTarget("MSEdge"), "msedge");
  assert.strictEqual(audioTarget("308046B0AF4A39CB"), "firefox");
  assert.strictEqual(audioTarget("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"), "AppleMusic");
});

test("a desktop player's exe name is used", () => {
  assert.strictEqual(audioTarget("vlc.exe"), "vlc");
  assert.strictEqual(audioTarget("C:\\Program Files\\Foo\\foo-player.exe"), "foo-player");
});

test("anything unresolved captures nothing", () => {
  for (const source of ["", null, undefined, 7, "Some.Package_abc!App", "bad name.exe\nvol 1"]) assert.strictEqual(audioTarget(source), "");
});

test("media commands only target the displayed app and its supported capabilities", () => {
  const source = "AppleInc.AppleMusicWin_nzyj5cx40ttqa!App";
  const track = { active: true, source, duration: 240, controls: { next: false, seek: true } };
  assert.strictEqual(mediaSourceName(source), "Apple Music");
  assert.strictEqual(mediaSourceName("Chrome"), "Chrome");
  assert.strictEqual(mediaCommand(track, "toggle", "Chrome"), null);
  assert.strictEqual(mediaCommand(track, "next", source), null);
  assert.strictEqual(mediaCommand(track, "seek", source, Infinity), null);
  const args = mediaCommand(track, "seek", source, 250);
  assert.deepStrictEqual(args.slice(0, 2), ["seek", "240"]);
  assert.strictEqual(Buffer.from(args[2], "base64").toString(), source);
});

test("music source choices use distinct Windows app IDs, readable labels, and safe values", () => {
  const apple = "AppleInc.AppleMusicWin_nzyj5cx40ttqa!App";
  assert.deepStrictEqual(mediaSources(["Spotify.exe", apple, "Chrome", "Chrome", "", null, "Media\nOther", " Unknown"]), [
    { id: apple, name: "Apple Music" }, { id: "Chrome", name: "Chrome" }, { id: "Spotify.exe", name: "Spotify" },
  ]);
  assert.strictEqual(validMediaSource(""), true);
  assert.strictEqual(validMediaSource("x".repeat(1025)), false);
  assert.strictEqual(validMediaSource(" App"), false);
});

test("the Windows media watcher selects the preferred app and falls back when it closes", { skip: process.platform !== "win32", timeout: 20000 }, async () => {
  const script = path.join(__dirname, "..", "src", "media.ps1");
  const commands = `
$ErrorActionPreference = 'Stop'
$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile('${script.replace(/'/g, "''")}', [ref]$tokens, [ref]$errors)
if ($errors) { throw $errors[0].Message }
$definition = $ast.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Select-MediaSession' }, $true)
. ([scriptblock]::Create($definition.Extent.Text))
function New-Player($id, $status, $label) {
  $player = [pscustomobject]@{SourceAppUserModelId=$id; Status=$status; Label=$label}
  $player | Add-Member ScriptMethod GetPlaybackInfo { [pscustomobject]@{PlaybackStatus=$this.Status} }
  $player
}
$spotify = New-Player 'Spotify.exe' 4 'Spotify'
$apple = New-Player 'AppleMusic' 5 'Apple paused'
$browser = New-Player 'Chrome' 4 'Chrome'
$applePlaying = New-Player 'AppleMusic' 4 'Apple playing'
$players = @($spotify, $apple, $browser)
@(
  (Select-MediaSession $players '' $browser).Label
  (Select-MediaSession $players 'AppleMusic' $browser).Label
  (Select-MediaSession @($spotify, $browser) 'AppleMusic' $browser).Label
  (Select-MediaSession @($spotify, $apple, $applePlaying) 'AppleMusic' $browser).Label
  (Select-MediaSession @($apple) '' $apple).Label
) -join '|'
`;
  const shell = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(commands, "utf16le").toString("base64")], { windowsHide: true });
  let stdout = "", stderr = "";
  shell.stdout.on("data", chunk => { stdout += chunk; });
  shell.stderr.on("data", chunk => { stderr += chunk; });
  const [code] = await require("node:events").once(shell, "close");
  assert.strictEqual(code, 0, stderr);
  assert.strictEqual(stdout.trim(), "Spotify|Apple paused|Spotify|Apple playing|Apple paused");
});

// the real capture code, compiled as the app does, driven over stdin
test("a target with no process gives one flat line, and switching gives another", { skip: process.platform !== "win32", timeout: 60000 }, async () => {
  const script = path.join(__dirname, "..", "src", "spotify-audio.ps1");
  assert.ok(fs.existsSync(script));
  const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], { windowsHide: true });
  let out = "", err = "";
  p.stdout.on("data", d => { out += d; });
  p.stderr.on("data", d => { err += d; });
  const flat = new RegExp(`^${Array(24).fill("0").join(",")}\\r?$`, "gm");
  const flats = () => (out.match(flat) || []).length;
  const until = async n => { for (let i = 0; i < 300 && flats() < n; i++) await new Promise(r => setTimeout(r, 100)); };
  try {
    p.stdin.write("target islet-no-such-process\n");
    await until(1);
    await new Promise(r => setTimeout(r, 1500)); // a line from the starting target may come first
    const settled = flats();
    assert.ok(settled >= 1, `no flat line: ${err}`);
    await new Promise(r => setTimeout(r, 1500));
    assert.strictEqual(flats(), settled, "stays quiet while waiting");
    p.stdin.write("target\n");
    await until(settled + 1);
    assert.strictEqual(flats(), settled + 1, `no flat line after switching: ${err}`);
  } finally { p.kill(); }
});
