/* Shared kana tables — the single source of truth for both apps.
   GOJU/DAKU/YOON rows: [rowLabel, cells]; cell: [hiragana, katakana, romaji, odd?]
   KANA_INFO: per-base-sound guide content (sound note + both mnemonics),
   keyed by guide romaji (the particle を is keyed "wo"). */
const GOJU=[["—",[["あ","ア","a"],["い","イ","i"],["う","ウ","u"],["え","エ","e"],["お","オ","o"]]],["K",[["か","カ","ka"],["き","キ","ki"],["く","ク","ku"],["け","ケ","ke"],["こ","コ","ko"]]],["S",[["さ","サ","sa"],["し","シ","shi",1],["す","ス","su"],["せ","セ","se"],["そ","ソ","so"]]],["T",[["た","タ","ta"],["ち","チ","chi",1],["つ","ツ","tsu",1],["て","テ","te"],["と","ト","to"]]],["N",[["な","ナ","na"],["に","ニ","ni"],["ぬ","ヌ","nu"],["ね","ネ","ne"],["の","ノ","no"]]],["H",[["は","ハ","ha"],["ひ","ヒ","hi"],["ふ","フ","fu",1],["へ","ヘ","he"],["ほ","ホ","ho"]]],["M",[["ま","マ","ma"],["み","ミ","mi"],["む","ム","mu"],["め","メ","me"],["も","モ","mo"]]],["Y",[["や","ヤ","ya"],null,["ゆ","ユ","yu"],null,["よ","ヨ","yo"]]],["R",[["ら","ラ","ra"],["り","リ","ri"],["る","ル","ru"],["れ","レ","re"],["ろ","ロ","ro"]]],["W",[["わ","ワ","wa"],null,null,null,["を","ヲ","o",1]]],["N",[["ん","ン","n"],null,null,null,null]]];
const DAKU=[["G",[["が","ガ","ga"],["ぎ","ギ","gi"],["ぐ","グ","gu"],["げ","ゲ","ge"],["ご","ゴ","go"]]],["Z",[["ざ","ザ","za"],["じ","ジ","ji",1],["ず","ズ","zu"],["ぜ","ゼ","ze"],["ぞ","ゾ","zo"]]],["D",[["だ","ダ","da"],["ぢ","ヂ","ji",1],["づ","ヅ","zu",1],["で","デ","de"],["ど","ド","do"]]],["B",[["ば","バ","ba"],["び","ビ","bi"],["ぶ","ブ","bu"],["べ","ベ","be"],["ぼ","ボ","bo"]]],["P",[["ぱ","パ","pa"],["ぴ","ピ","pi"],["ぷ","プ","pu"],["ぺ","ペ","pe"],["ぽ","ポ","po"]]]];
const YOON=[["K",[["きゃ","キャ","kya"],["きゅ","キュ","kyu"],["きょ","キョ","kyo"]]],["S",[["しゃ","シャ","sha",1],["しゅ","シュ","shu",1],["しょ","ショ","sho",1]]],["T",[["ちゃ","チャ","cha",1],["ちゅ","チュ","chu",1],["ちょ","チョ","cho",1]]],["N",[["にゃ","ニャ","nya"],["にゅ","ニュ","nyu"],["にょ","ニョ","nyo"]]],["H",[["ひゃ","ヒャ","hya"],["ひゅ","ヒュ","hyu"],["ひょ","ヒョ","hyo"]]],["M",[["みゃ","ミャ","mya"],["みゅ","ミュ","myu"],["みょ","ミョ","myo"]]],["R",[["りゃ","リャ","rya"],["りゅ","リュ","ryu"],["りょ","リョ","ryo"]]],["G",[["ぎゃ","ギャ","gya"],["ぎゅ","ギュ","gyu"],["ぎょ","ギョ","gyo"]]],["J",[["じゃ","ジャ","ja",1],["じゅ","ジュ","ju",1],["じょ","ジョ","jo",1]]],["B",[["びゃ","ビャ","bya"],["びゅ","ビュ","byu"],["びょ","ビョ","byo"]]],["P",[["ぴゃ","ピャ","pya"],["ぴゅ","ピュ","pyu"],["ぴょ","ピョ","pyo"]]]];
const EXTRA=[["ファ","fa"],["フィ","fi"],["フェ","fe"],["フォ","fo"],["ティ","ti"],["ディ","di"],["トゥ","tu"],["ドゥ","du"],["ウィ","wi"],["ウェ","we"],["ウォ","wo"],["チェ","che"],["シェ","she"],["ジェ","je"],["ヴ","vu"],["クォ","kwo"]];
const KANA_INFO={"a":{"s":"\"ah\" as in father","mh":"An <strong>almond</strong> hanging from a crossed twig — \"ah\" as in <strong>almond</strong>.","mk":"An <strong>art</strong> easel frame seen from the side — \"ah\" as in <strong>art</strong>."},"i":{"s":"\"ee\" as in feet","mh":"Two <strong>eels</strong> swimming side by side, one longer.","mk":"An <strong>easel</strong> leg propping up a canvas."},"u":{"s":"short \"oo\" (as in food) with relaxed, unrounded lips","mh":"A <strong>duck</strong> in profile, beak tipped up going \"oo\".","mk":"A <strong>roof</strong> with a chimney — you're under it going \"ooh\"."},"e":{"s":"\"eh\" as in bed","mh":"An <strong>egret</strong>: long neck, flat back on the water.","mk":"An <strong>I-beam</strong> girder — an engineer's E."},"o":{"s":"\"oh\" as in more","mh":"A <strong>golf</strong> ball flying off the tee, flag flicking right.","mk":"An <strong>oar</strong> dipping into the water."},"ka":{"s":"","mh":"A <strong>kite</strong> with the string whipping off it.","mk":"A <strong>karate</strong> chop splitting a board."},"ki":{"s":"","mh":"A <strong>key</strong> with two teeth.","mk":"The same <strong>key</strong>, teeth filed flat."},"ku":{"s":"","mh":"A <strong>cuckoo's</strong> open beak.","mk":"A <strong>croissant</strong> curl."},"ke":{"s":"","mh":"A <strong>keg</strong> with the tap on its side.","mk":"A <strong>kettle</strong> with a handle."},"ko":{"s":"","mh":"Two <strong>coins</strong> stacked flat.","mk":"A <strong>corner</strong> bracket — half a box."},"sa":{"s":"","mh":"A <strong>sardine</strong> on a hook, crossed by the rod.","mk":"A <strong>cactus</strong> with two arms, stuck in <strong>sand</strong>."},"shi":{"s":"\"she\"","mh":"A <strong>shoehorn</strong> curving up at the heel.","mk":"<strong>She</strong> has a big <strong>smiley</strong> face tipped left — two eyes and a smile sweeping up."},"su":{"s":"","mh":"A <strong>swing</strong> hanging from a looped rope.","mk":"A <strong>ski</strong> slope with a jump at the bottom."},"se":{"s":"\"seh\"","mh":"A <strong>seesaw</strong> on its post, tipping back.","mk":"A <strong>scythe</strong> curving to its point."},"so":{"s":"","mh":"A zigzag <strong>stitch</strong> — sewing.","mk":"Two loose <strong>sewing</strong> stitches."},"ta":{"s":"","mh":"Literally a <strong>t</strong> next to an <strong>a</strong>: ta.","mk":"A luggage <strong>tag</strong> with a slash across it."},"chi":{"s":"\"chee\"","mh":"A <strong>cheerleader</strong> leaning back, ponytail out.","mk":"A <strong>cheap</strong> price tag — a 7 with a line through it."},"tsu":{"s":"\"tsu\" — like the end of cats","mh":"A <strong>tsunami</strong> curling over.","mk":"A <strong>tsunami</strong> wave with <strong>two</strong> droplets flying off the top."},"te":{"s":"\"teh\"","mh":"A <strong>telephone</strong> pole with the wire drooping.","mk":"A <strong>te</strong>levision antenna on a roof."},"to":{"s":"\"toh\"","mh":"A <strong>toe</strong> with a splinter in it.","mk":"A <strong>totem</strong> pole with one peg."},"na":{"s":"","mh":"A <strong>knot</strong> tied in a rope.","mk":"A <strong>knife</strong> driven through a board."},"ni":{"s":"\"nee\"","mh":"A <strong>needle</strong> and two stitches beside it.","mk":"Two lines — and <strong>ni</strong> means <strong>two</strong> in Japanese."},"nu":{"s":"","mh":"<strong>Noodles</strong> twirled on chopsticks, one strand escaping.","mk":"The same <strong>noodles</strong>, chopsticks crossed, no loop."},"ne":{"s":"\"neh\"","mh":"A <strong>cat</strong> curled up with its tail looping (猫 = neko).","mk":"A <strong>nest</strong> wedged in a tree fork."},"no":{"s":"","mh":"The swirl of a <strong>\"no entry\"</strong> sign.","mk":"A single slash: <strong>no</strong>."},"ha":{"s":"(as a particle it's read \"wa\")","mh":"A capital <strong>H</strong> with a small a — and a <strong>house</strong> with a chimney.","mk":"Two legs of someone doubled over laughing, <strong>ha ha</strong>."},"hi":{"s":"\"hee\" — breathy h, as in \"huge\"","mh":"A wide <strong>grin</strong> — hee hee.","mk":"The <strong>heel</strong> of a shoe from the side."},"fu":{"s":"soft — between f and h, no teeth on the lip","mh":"Mount <strong>Fuji</strong> with two clouds beside it.","mk":"The bare slope of <strong>Fuji</strong> in one stroke."},"he":{"s":"\"heh\" (as a particle it's read \"e\")","mh":"A <strong>hill</strong> you hike over. Same shape in both scripts.","mk":"The same <strong>hill</strong> — the one freebie in the whole chart."},"ho":{"s":"","mh":"The は <strong>house</strong> plus an antenna — Santa on the roof, ho ho ho.","mk":"A <strong>ho</strong>ly cross with two sparks shining underneath."},"ma":{"s":"","mh":"<strong>Mama</strong> with two arms out and a bun in her hair.","mk":"An open <strong>mouth</strong> with the tongue showing."},"mi":{"s":"\"mee\"","mh":"A <strong>mermaid's</strong> tail curling under her.","mk":"Three strokes — and <strong>mi</strong> is the native root for <strong>three</strong> (as in mittsu)."},"mu":{"s":"","mh":"A <strong>cow</strong> face: muuu.","mk":"A <strong>muzzle</strong>, or a scoop tipped forward."},"me":{"s":"\"meh\"","mh":"An <strong>eye</strong> with a lash — め literally means eye.","mk":"A scar slashed across an eye — <strong>me</strong> literally means eye."},"mo":{"s":"","mh":"A fishing hook with two <strong>more</strong> worms on it.","mk":"The same fishing hook with two <strong>more</strong> worms, straightened out."},"ya":{"s":"","mh":"A <strong>yacht</strong> with mast and sail.","mk":"The same <strong>yacht</strong>, sail only."},"yu":{"s":"","mh":"A <strong>unique</strong> fish swimming right in a <strong>U-turn</strong> loop.","mk":"A <strong>U-magnet</strong> lying on its side."},"yo":{"s":"","mh":"Someone doing <strong>yoga</strong>, folded over their knees.","mk":"A backwards E — three <strong>yo</strong>ga mats stacked on shelves."},"ra":{"s":"between R and L — tongue taps like the d in ladder","mh":"A <strong>rabbit</strong> sitting up, one ear laid back.","mk":"A bowl of <strong>ramen</strong> on a table."},"ri":{"s":"\"ree\" — same quick R/L tongue tap as ra","mh":"Two banks of a <strong>river</strong>.","mk":"The same <strong>river</strong>, straightened."},"ru":{"s":"same quick R/L tongue tap as ra, with unrounded \"u\"","mh":"A <strong>route</strong> that loops back on itself.","mk":"Two legs <strong>running</strong> that route."},"re":{"s":"\"reh\" — same quick R/L tongue tap as ra","mh":"A <strong>ribbon</strong> streaming off to the side.","mk":"A <strong>ramp</strong> — or a hockey stick."},"ro":{"s":"\"roh\" — same quick R/L tongue tap as ra","mh":"A <strong>road</strong> with no loop — dead end.","mk":"A <strong>robot's</strong> square head."},"wa":{"s":"","mh":"A <strong>whale</strong> with a curl of spout.","mk":"An open mouth: <strong>wah!</strong>"},"wo":{"s":"pronounced \"o\" — only ever the object particle","mh":"An <strong>ox</strong> with horns, dragging a yoke behind it.","mk":"Rare (stylised/manga): like <strong>フ</strong> with a middle bar — read <strong>o</strong>."},"n":{"s":"the only consonant that stands alone; it takes a full beat","mh":"A lazy cursive <strong>n</strong>.","mk":"A <strong>wink</strong> — one eye, one lash sweeping up."}};

/* kana string -> romaji, driven by the tables above. Handles yoon combos,
   extended foreign combos (both scripts), small tsu doubling, and the
   katakana long-vowel bar. Ignores benign spaces/punctuation; returns null
   when a character is unknown (kanji), letting callers fall back.         */
const KANA2ROM = (() => {
  const m = {};
  for (const rows of [GOJU, DAKU, YOON])
    for (const [, cells] of rows)
      for (const c of cells) if (c) { m[c[0]] = c[2]; m[c[1]] = c[2]; }
  const EXT = [
    ...EXTRA,
    ["ヴァ","va"],["ヴィ","vi"],["ヴェ","ve"],["ヴォ","vo"],
    ["ツァ","tsa"],["ツィ","tsi"],["ツェ","tse"],["ツォ","tso"],
    ["デュ","dyu"],["テュ","tyu"],["フュ","fyu"],
    ["クァ","kwa"],["クィ","kwi"],["クェ","kwe"],
    ["イェ","ye"],["ヂャ","ja"],["ヂュ","ju"],["ヂョ","jo"],
  ];
  const toHira = (s) => s.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  for (const [kk, r] of EXT) {
    m[kk] = r;
    const h = toHira(kk);
    if (!m[h]) m[h] = r;
  }
  return m;
})();
function kanaToRomaji(s) {
  let out = "", dbl = false;
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (/[\s\u3000・、。？！?!]/.test(ch)) { i++; continue; }
    if (ch === "っ" || ch === "ッ") { dbl = true; i++; continue; }
    if (ch === "ー") {
      const v = out.match(/[aeiou]$/);
      out += v ? v[0] : "";
      i++; continue;
    }
    const two = KANA2ROM[s.slice(i, i + 2)], one = KANA2ROM[ch];
    const r = two || one;
    if (!r) return null;
    out += (dbl && !/^[aeiou]/.test(r) ? r[0] : "") + r;
    dbl = false;
    i += two ? 2 : 1;
  }
  return out;
}

/* Look-alike pairs, shared by the guide's chapter and the trainer's
   Look-alikes deck / match-mode distractors. */
const TRICKY = [
  {"g":["シ","ツ","ン","ソ"],"l":["shi","tsu","n","so"],"p":"The famous four — stroke direction splits them in two. <b>シ</b> and <b>ン</b> sweep <b>up from the bottom-left</b> (dots stack down the left side); <b>ツ</b> and <b>ソ</b> sweep <b>down from the top-right</b> (dots sit along the top). Two dots = シ/ツ, one dot = ン/ソ."},
  {"g":["ぬ","め"],"l":["nu","me"],"p":"ぬ has the extra loop trailing off — the escaping noodle. め stops clean."},
  {"g":["る","ろ"],"l":["ru","ro"],"p":"る loops at the bottom, ろ doesn't. The route comes back; the road is a dead end."},
  {"g":["れ","わ","ね"],"l":["re","wa","ne"],"p":"Same body, different tail: れ flicks <b>out</b>, わ curls <b>in</b>, ね loops all the way round (the cat's tail)."},
  {"g":["あ","お"],"l":["a","o"],"p":"あ has a cross on top and a smooth inner loop; お starts with one flat bar, loops up-right, and flicks a separate dot on the right."},
  {"g":["さ","ち"],"l":["sa","chi"],"p":"Look which way the belly bulges: in printed fonts さ curves out to the <b>left</b> (a backwards 5), while ち curves out to the <b>right</b> (like a 5)."},
  {"g":["は","ほ","ま"],"l":["ha","ho","ma"],"p":"All three share the right-side loop: は has <b>one</b> crossbar, ほ has <b>two</b> crossbars (the antenna on the house), and ま has <b>two</b> crossbars with no left vertical pole."},
  {"g":["さ","き"],"l":["sa","ki"],"p":"き has two crossbars, さ has one. Two teeth on the key."},
  {"g":["ク","ワ","ケ","タ"],"l":["ku","wa","ke","ta"],"p":"Look at the top-left: ク starts with a slanted tick, ワ drops straight down on the left, ケ extends a horizontal arm right with a leg from its middle, and タ adds an extra slash inside ク."},
  {"g":["フ","ワ","ウ"],"l":["fu","wa","u"],"p":"Each adds one stroke at the top: フ is bare, ワ adds a short left vertical wall, and ウ adds the chimney tick on top."},
  {"g":["コ","ユ","ヨ","ロ"],"l":["ko","yu","yo","ro"],"p":"Box shapes: コ is open on the left, ユ is open on the left with a wide base sticking out, ヨ adds a middle bar (three bars total), and ロ closes all four sides."},
  {"g":["ア","マ"],"l":["a","ma"],"p":"ア has a long curved leg sweeping <b>down-left</b> from the middle; マ ends with a short tick slanting <b>down-right</b>."},
  {"g":["ヌ","メ"],"l":["nu","me"],"p":"メ is two crossed strokes; ヌ starts with a flat horizontal top bar before crossing down."},
  {"g":["ネ","ホ"],"l":["ne","ho"],"p":"ネ has a slanted stroke on top; ホ starts with a clean vertical cross."},
  {"g":["チ","テ"],"l":["chi","te"],"p":"チ starts with a short slanted tick above one horizontal bar; テ starts with two flat horizontal bars."}
];

/* script counterparts for every character, both directions */
const H2K = {}, K2H = {};
for (const rows of [GOJU, DAKU, YOON])
  for (const [, cells] of rows)
    for (const c of cells) if (c) { H2K[c[0]] = c[1]; K2H[c[1]] = c[0]; }
