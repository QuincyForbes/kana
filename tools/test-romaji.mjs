// Tests for the trainer's answer-checking pipeline (romaji aliases, long
// vowels, particles, modifiers, kana/IME input).
//   node tools/test-romaji.mjs
import { loadApp, checker } from './load-app.mjs';

const { CARDS, checkTyped, spokenRom, answerRom, cardJp, cardGloss, numToRomaji, numNorm } = loadApp();
const { is, done } = checker();
const byId = (id) => CARDS.find((c) => c.id === id);

const phrase = (kana, rom) => ({ type: 'phrase', kana, rom });
const char = (c, rom) => ({ type: 'char', char: c, rom });
const kanji = (k, furi, rom) => ({ type: 'kanji', kanji: k, furi, rom });

/* spokenRom: particles, small tsu, long-vowel bar */
is(spokenRom(phrase(['こ','ん','に','ち','は'], ['ko','n','ni','chi','*wa'])), 'konnichiwa', 'particle は → wa');
is(spokenRom(phrase(['け','っ','こ','う'], ['ke','~','ko','u'])), 'kekkou', 'small っ doubles');
is(spokenRom(phrase(['コ','ー','ヒ','ー'], ['ko','~','hi','~'])), 'koohii', 'ー stretches the vowel');

/* romaji: Hepburn, Kunrei, long-vowel leniency, macrons */
const konnichiwa = phrase(['こ','ん','に','ち','は'], ['ko','n','ni','chi','*wa']);
is(checkTyped('konnichiwa', konnichiwa), true, 'Hepburn phrase');
is(checkTyped('konnitiwa', konnichiwa), true, 'Kunrei ti → chi');
const kekkou = phrase(['け','っ','こ','う','で','す'], ['ke','~','ko','u','de','su']);
is(checkTyped('kekkoudesu', kekkou), true, 'long vowel spelled out');
is(checkTyped('kekkodesu', kekkou), true, 'long vowel collapsed');
is(checkTyped('kekkōdesu', kekkou), true, 'macron');
is(checkTyped('kekodesu', kekkou), false, 'missing doubled consonant rejected');

/* char cards: stored answer stays authoritative */
is(checkTyped('si', char('し', 'shi')), true, 'し accepts Kunrei si');
is(checkTyped('shi', char('し', 'shi')), true, 'し accepts shi');
is(checkTyped('ti', char('チ', 'chi')), true, 'チ accepts Kunrei ti');
is(checkTyped('ti', char('ティ', 'ti')), true, 'ティ accepts ti');
is(checkTyped('chi', char('ティ', 'ti')), false, 'ティ rejects chi');
is(checkTyped('hu', char('ふ', 'fu')), true, 'ふ accepts hu');
is(checkTyped('syu', char('しゅ', 'shu')), true, 'Kunrei syu → shu');

/* kana / IME input */
is(checkTyped('こんにちは', konnichiwa), true, 'hiragana IME input');
is(checkTyped('コンニチハ', konnichiwa), true, 'katakana folds to hiragana');
is(checkTyped('こんばんは', konnichiwa), false, 'wrong kana rejected');
is(checkTyped('し', char('し', 'shi')), true, 'single kana answer');
is(checkTyped('シ', char('シ', 'shi')), true, 'katakana char answer');

/* kanji cards */
const deguchi = kanji('出口', 'でぐち', 'deguchi');
is(checkTyped('deguchi', deguchi), true, 'kanji romaji');
is(checkTyped('でぐち', deguchi), true, 'kanji furigana');
is(checkTyped('出口', deguchi), true, 'kanji itself');

/* alternate spellings on a card */
const wo = { ...char('を', 'o'), alt: ['wo'] }, n = { ...char('ん', 'n'), alt: ['nn'] };
is(checkTyped('o', wo), true, 'を accepts o');
is(checkTyped('wo', wo), true, 'を accepts wo');
is(checkTyped('wa', wo), false, 'を still rejects a wrong answer');
is(checkTyped('n', n), true, 'ん accepts n');
is(checkTyped('nn', n), true, 'ん accepts IME-style nn');
is(checkTyped('wo', char('お', 'o')), false, 'お does not inherit the alternate spelling of を');

/* every card type has a Japanese side and a gloss (summary + progress lists) */
const custom = { type: 'custom', front: '日本', reading: 'にほん', mean: 'Japan' };
is(cardJp(custom), '日本', 'cardJp custom');
is(cardGloss(custom), 'Japan', 'cardGloss custom');
is(cardJp(konnichiwa), 'こんにちは', 'cardJp phrase');
is(cardJp(deguchi), '出口', 'cardJp kanji');
is(cardGloss(char('し', 'shi')), 'shi', 'cardGloss char');

/* answerRom passthrough */
is(answerRom(char('し', 'shi')), 'shi', 'answerRom char');
is(answerRom(konnichiwa), 'konnichiwa', 'answerRom phrase');

/* geminate tch / tti */
const dotchi = byId('p:どっち');
is(checkTyped('dotchi', dotchi), true, 'どっち accepts Hepburn dotchi');
is(checkTyped('dotti', dotchi), true, 'どっち accepts Kunrei dotti');
is(checkTyped('docchi', dotchi), true, 'どっち accepts IME docchi');

/* particle を in phrases: wo accepted, omitting を rejected */
is(checkTyped('mizuwokudasai', byId('p:みずをください')), true, 'みずをください accepts wo');
is(checkTyped('korewokudasai', byId('p:これをください')), true, 'これをください accepts wo');
is(checkTyped('eigo hanasemasu ka', byId('p:えいごをはなせますか')), false, 'omitting を in えいごをはなせますか is rejected');
is(checkTyped('mado aketemo ii desu ka', byId('p:まどをあけてもいいですか')), false, 'omitting を in まどをあけてもいいですか is rejected');

/* no false positives from vowel collapse */
is(checkTyped('ou', byId('hg-お')), false, 'お rejects ou');
is(checkTyped('ie', byId('p:いいえ')), false, 'いいえ rejects ie');
is(checkTyped('biru', byId('p:ビール')), false, 'ビール rejects biru');
is(checkTyped('toukyounikimasu', byId('p:とうきょうにいきます')), false, 'とうきょうにいきます rejects toukyounikimasu');

/* doubled う after long o/u (こううん, くううん) */
const kouun = { type: 'custom', front: '幸運', reading: 'こううん', mean: 'good luck' };
const kuuun = { type: 'custom', front: '空運', reading: 'くううん', mean: 'air freight' };
is(checkTyped('kouun', kouun), true, 'こううん accepts kouun');
is(checkTyped('kon', kouun), false, 'こううん rejects kon');
is(checkTyped('kuuun', kuuun), true, 'くううん accepts kuuun');
is(checkTyped('kun', kuuun), false, 'くううん rejects kun');

/* IME nn and Traditional Hepburn mb/mp */
is(checkTyped('kinnyoubi', byId('p:きんようび')), true, 'きんようび accepts IME nn');
is(checkTyped('sumimasenn', byId('p:すみません')), true, 'すみません accepts trailing IME nn');
is(checkTyped('kombanwa', byId('p:こんばんは')), true, 'こんばんは accepts Traditional Hepburn mb');
is(checkTyped('kombini', byId('p:コンビニ')), true, 'コンビニ accepts Traditional Hepburn mb');

/* full-width ASCII, IME punctuation, custom kanji front */
is(checkTyped('ｋｏｎｎｉｃｈｉｗａ', konnichiwa), true, 'full-width ASCII romaji accepted');
is(checkTyped('おげんきですか？', byId('p:おげんきですか')), true, 'IME punctuation stripped');
is(checkTyped('日本', custom), true, 'custom card accepts kanji front');

/* じ/ず vs ぢ/づ strict separation when reading, folded in listen mode */
is(checkTyped('di', byId('hg-じ')), false, 'じ rejects di');
is(checkTyped('dzi', byId('hg-じ')), false, 'じ rejects dzi');
is(checkTyped('du', byId('hg-ず')), false, 'ず rejects du');
is(checkTyped('dzu', byId('hg-ず')), false, 'ず rejects dzu');
is(checkTyped('dzi', byId('kt-ジ')), false, 'ジ rejects dzi');
is(checkTyped('dzu', byId('kt-ズ')), false, 'ズ rejects dzu');
is(checkTyped('di', byId('hg-ぢ')), true, 'ぢ accepts di');
is(checkTyped('dzi', byId('hg-ぢ')), true, 'ぢ accepts dzi');
is(checkTyped('du', byId('hg-づ')), true, 'づ accepts du');
is(checkTyped('dzu', byId('hg-づ')), true, 'づ accepts dzu');
const tsuzuku = { type: 'custom', front: '続く', reading: 'つづく', mean: 'to continue' };
const hanaji = { type: 'custom', front: '鼻血', reading: 'はなぢ', mean: 'nosebleed' };
is(checkTyped('tsuzuku', tsuzuku), true, 'つづく accepts tsuzuku');
is(checkTyped('tsuduku', tsuzuku), true, 'つづく accepts tsuduku');
is(checkTyped('tsudzuku', tsuzuku), true, 'つづく accepts tsudzuku');
is(checkTyped('hanaji', hanaji), true, 'はなぢ accepts hanaji');
is(checkTyped('hanadi', hanaji), true, 'はなぢ accepts hanadi');
is(checkTyped('hanadzi', hanaji), true, 'はなぢ accepts hanadzi');
is(checkTyped('じ', byId('hg-ぢ'), { listen: true }), true, 'listen mode folds じ → ぢ');
is(checkTyped('ぢ', byId('hg-じ'), { listen: true }), true, 'listen mode folds ぢ → じ');
is(checkTyped('ぢ', byId('hg-じ')), false, 'non-listen mode rejects ぢ for じ');
is(checkTyped('ず', byId('hg-づ'), { listen: true }), true, 'listen mode folds ず → づ');
is(checkTyped('づ', byId('hg-ず'), { listen: true }), true, 'listen mode folds づ → ず');
is(checkTyped('お', byId('hg-を'), { listen: true }), true, 'listen mode folds お → を');
is(checkTyped('を', byId('hg-お'), { listen: true }), true, 'listen mode folds を → お');
is(checkTyped('を', byId('hg-お')), false, 'non-listen mode rejects を for お');

/* numToRomaji / numNorm extensions */
is(numToRomaji(0), 'zero', '0 → zero');
is(numToRomaji(11000), 'ichimanissen', '11000 → ichimanissen');
is(numNorm('jū'), numNorm('juu'), 'numNorm accepts macrons (jū)');
is(numNorm('iti'), numNorm('ichi'), 'numNorm accepts Kunrei (iti)');
is(numNorm('issen'), numNorm(numToRomaji(1000)), 'numNorm equates issen and sen');
is(numNorm('ichiman issen'), numNorm(numToRomaji(11000)), 'numNorm handles ichiman issen');
is(numNorm('にひゃく'), numNorm(numToRomaji(200)), 'numNorm accepts kana input (にひゃく)');

done();
