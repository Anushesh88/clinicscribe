// Devanagari → readable Hinglish, for what people SEE (transcript, names, free notes).
// Chrome hi-IN writes everything in Devanagari, even "treatment" and "left". The extraction rules keep
// reading the original words (normalize.ts), so nothing clinical depends on these spellings.
import { DEVA_WORDS } from './devanagari.ts';

const DEVA = /[ऀ-ॿ]/;
const key = (w: string): string =>
  w
    .normalize('NFC')
    .replace(/[​-‏﻿]/g, '')
    .replace(/ँ/g, 'ं')
    .replace(/़/g, '');

// ---------- transliteration ----------

const CONS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh',
  ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l',
  व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const NUKTA: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'd', ढ: 'dh', फ: 'f' };
const VOWEL: Record<string, string> = { अ: 'a', आ: 'A', इ: 'i', ई: 'I', उ: 'u', ऊ: 'U', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e' };
const MATRA: Record<string, string> = { 'ा': 'A', 'ि': 'i', 'ी': 'I', 'ु': 'u', 'ू': 'U', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
const VIRAMA = '्';

interface Unit { c: string; v: string; nasal: string } // v: '@' inherent a, '' none

/** One Devanagari word in Latin letters, with Hindi schwa deletion: "रमेश" → "ramesh", "समझना" → "samajhna". */
export function romanWord(word: string): string {
  const ch = [...word.normalize('NFC').replace(/[​-‏﻿]/g, '')];
  const u: Unit[] = [];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (CONS[c]) {
      let cons = CONS[c];
      if (ch[i + 1] === '़') { cons = NUKTA[c] ?? cons; i++; }
      if (c === 'ज' && ch[i + 1] === VIRAMA && ch[i + 2] === 'ञ') { cons = 'gy'; i += 2; }
      let v = '@';
      if (MATRA[ch[i + 1]]) v = MATRA[ch[++i]];
      else if (ch[i + 1] === VIRAMA) { v = ''; i++; }
      u.push({ c: cons, v, nasal: '' });
    } else if (VOWEL[c]) u.push({ c: '', v: VOWEL[c], nasal: '' });
    else if (c === 'ं' || c === 'ँ') { if (u.length) u[u.length - 1].nasal = 'n'; }
    else if (c === 'ः') { if (u.length) u[u.length - 1].nasal = 'h'; }
    else if (/[a-z0-9]/i.test(c)) u.push({ c, v: '', nasal: '' });
  }
  const last = u.length - 1;
  if (last > 0 && u[last].v === '@' && !u[last].nasal) {
    // "chandra", "satya" keep the final a after a cluster; "naam", "dard" do not
    if (!(u[last - 1].v === '' && /^[ryv]$/.test(u[last].c))) u[last].v = '';
  }
  for (let i = last - 1; i > 0; i--) {
    if (u[i].v === '@' && !u[i].nasal && u[i + 1].v !== '' && u[i + 1].c && u[i - 1].v !== '') u[i].v = '';
  }
  const vowels = u.filter((x) => x.v !== '').length;
  return u
    .map((x, i) => {
      const end = i === last;
      const v =
        x.v === '@' ? 'a'
        : x.v === 'A' ? (vowels === 1 && (!end || x.nasal) ? 'aa' : 'a')
        : x.v === 'I' ? (end || !x.c ? 'i' : 'ee')
        : x.v === 'U' ? (end ? 'u' : 'oo')
        : x.v;
      const nasal = x.nasal === 'n' && u[i + 1] && /^(?:p|f|b|bh|m)$/.test(u[i + 1].c) ? 'm' : x.nasal;
      return x.c + v + nasal;
    })
    .join('');
}

/** Consonant outline, for "is this the same word / name?" across spellings ("Ayyar" ~ "Iyer"). */
export function soundKey(word: string): string {
  return romanText(word)
    .toLowerCase()
    .replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/[cq]/g, 'k').replace(/w/g, 'v').replace(/z/g, 'j')
    .replace(/[^a-z]/g, '')
    .replace(/[aeiouyh]/g, '')
    .replace(/(.)\1+/g, '$1');
}

const romanText = (s: string): string => s.replace(/[ऀ-ॿ]+/g, (w) => romanWord(w));

// ---------- dictionary ----------

/** English words (and drugs) that Chrome spells in Devanagari; the Devanagari side comes from DEVA_WORDS. */
const ENGLISH = new Set(
  `keep side doctor sir madam already yes no ok sorry for is in on after and done complete sensitivity sensitive left right upper
  lower back front wisdom tooth teeth molar premolar canine incisor first second third number jaw caries cavity decay deep rct root
  canal treatment filling filled extraction missing crown cap scaling cleaning polishing xray opg iopa implant bridge denture fracture
  mobile mobility pus abscess healthy normal follow up review checkup visit mouthwash mouth wash gel syrup tablet capsule paste
  toothpaste gargle rinse mg ml dose allergy allergic penicillin sulfa aspirin iodine latex reaction suit painkiller scribe mark change
  remove delete cancel note read plan prescription save consultation add confirm correct help pause resume medicine pain
  augmentin azithral azee hexidine rexidine metrogyl metronidazole zerodol brufen combiflam dolo ketorol enzoflam pan pantoprazole
  amoxicillin amoxyclav mox clindamycin diclofenac voveran paracetamol ibuprofen aceclofenac azithromycin chlorhexidine betadine
  calpol crocin meftal becosules sensodyne mucopain kenacort septran doxy cefixime taxim ultracet tramadol rablet omez`.split(/\s+/),
);
const UPPER: Record<string, string> = { rct: 'RCT', opg: 'OPG', iopa: 'IOPA', xray: 'X-ray' };

/** Hindi words as people type them, plus English words missing from DEVA_WORDS. */
const WORDS = `
है hai|हैं hain|हूं hoon|हू hoon|हो ho|था tha|थी thi|थे the|का ka|की ki|के ke|को ko|में mein|मे mein|मैं main|से se|पर par|और aur|या ya
तो to|भी bhi|ही hi|नहीं nahi|नही nahi|ना na|न na|हां haan|हा haan|जी ji|ठीक theek|सही sahi|वो woh|वह woh|यह yeh|ये yeh|इस is|उस us|कर kar
किया kiya|हुआ hua|हुई hui|हुए hue|गया gaya|गई gayi|गयी gayi|रहा raha|रही rahi|रहे rahe|दो do|दे de|दें dein|दिया diya|दीजिए dijiye
लीजिए lijiye|लीजिये lijiye|कीजिए kijiye|करिए kariye|चाहिए chahiye|चाहिये chahiye|पड़ेगा padega|पड़ेगी padegi|होगा hoga|होगी hogi|बाद baad
पहले pehle|अभी abhi|आज aaj|कल kal|परसों parson|हफ्ते hafte|हफ्ता hafta|दिन din|दिनों dino|महीने mahine|महीना mahina|साल saal|बार baar
रोज roz|सुबह subah|शाम shaam|रात raat|दोपहर dopahar|खाना khana|खाने khane|गोली goli|दवाई dawai|दवा dawa|दवाइयां dawaiyan|बहुत bahut
ज्यादा zyada|थोड़ा thoda|थोड़ी thodi|अच्छा accha|अच्छी acchi|अच्छे acche|मुंह muh|तरफ taraf|वाला wala|वाले wale|वाली wali|पानी paani
मुझे mujhe|मुझको mujhko|मेरा mera|मेरी meri|मेरे mere|मैंने maine|हमें humein|हम hum|आप aap|आपको aapko|आपका aapka|आपकी aapki|आपके aapke
आना aana|आइए aaiye|फिर phir|दोबारा dobara|तक tak|लिए liye|क्या kya|क्यों kyun|कब kab|कहां kahan|कैसे kaise|कितने kitne|कितना kitna
कोई koi|कुछ kuch|सब sab|मत mat|बिना bina|लेकिन lekin|मगर magar|जरूरत zaroorat|दर्द dard|ठंडा thanda|ठंडी thandi|गरम garam|गर्म garam
मीठा meetha|खून khoon|मसूड़े masoode|मसूड़ों masoodon|मसूड़ा masooda|सूजन sujan|बदबू badbu|दांत daant|दांतों daanton|दाढ़ daadh|अक्ल akal
नीचे neeche|ऊपर upar|उपर upar|बाएं baayein|बायें baayein|बायां baayan|बाईं baayin|दाएं daayein|दायें daayein|दायां daayan|दाईं daayin
दाहिने dahine|दाहिना dahina|दाहिनी dahini|आगे aage|पीछे peeche|सामने saamne|कीड़ा keeda|कीड़े keede|साहब sahab|साहेब saheb|बुखार bukhar
खराब kharab|निकालना nikalna|निकालनी nikalni|लगाना lagana|लगानी lagani|लगा laga|लगी lagi|लगता lagta|लगती lagti|होता hota|होती hoti|होते hote
नाम naam|उम्र umar|उमर umar|आयु aayu|मरीज mareez|नया naya|नई nayi|नयी nayi|नए naye|जोड़ो jodo|खोलो kholo|खोलिए kholiye|हटाओ hatao|बताओ batao
बताइए bataiye|दिखाओ dikhao|शुरू shuru|बंद band|इलाज ilaaj|सफाई safai|गहरा gehra|गहरी gehri|ज़रूर zaroor|जरूर zaroor|शायद shayad|पता pata
एक ek|तीन teen|चार chaar|पांच paanch|छह chhe|छः chhe|छे chhe|सात saat|आठ aath|नौ nau|दस das|ग्यारह gyarah|बारह barah|तेरह terah
चौदह chaudah|पंद्रह pandrah|पन्द्रह pandrah|सोलह solah|सत्रह satrah|अठारह atharah|उन्नीस unnees|बीस bees|पच्चीस pachees|तीस tees
छत्तीस chhattis|चालीस chalis|बयालीस bayalis|पचास pachas|साठ saath|सत्तर sattar|अस्सी assi|नब्बे nabbe|सौ sau|हजार hazaar|पहला pehla
दूसरा doosra|तीसरा teesra|चौथा chautha|पांचवा paanchva|छठा chhatha|सातवां saatva|आठवां aathva|सोमवार somvaar|मंगलवार mangalvaar
बुधवार budhvaar|गुरुवार guruvaar|शुक्रवार shukravaar|शनिवार shanivaar|रविवार ravivaar|सिंह singh|राम ram|लाल lal|दास das|सुनीता sunita
अनीता anita|सूरज suraj|राव rao|खान khan|शाह shah|झा jha|कौर kaur|बाई bai|भाई bhai|जान jaan|मिलीग्राम mg|मिलिग्राम mg|मिलीलीटर ml|मिलीलिटर ml|मिली ml|दीप deep|वर्मा verma|शेख sheikh|मनीषा manisha|मोहम्मद mohammed|अय्यर iyer|सुनील sunil|अनिता anita
ज़ीरो zero|जीरो zero|वन one|टू two|थ्री three|फोर four|फाइव five|सिक्स six|सेवन seven|सेवेन seven|एट eight|नाइन nine|टेन ten
इलेवन eleven|ट्वेल्व twelve|थर्टीन thirteen|फोर्टीन fourteen|फिफ्टीन fifteen|सिक्सटीन sixteen|सेवनटीन seventeen|एटीन eighteen
नाइनटीन nineteen|ट्वेंटी twenty|थर्टी thirty|फोर्टी forty|फिफ्टी fifty|सिक्सटी sixty|सेवंटी seventy|एटी eighty|नाइंटी ninety
हंड्रेड hundred|पेशेंट patient|पेशंट patient|पेशन्ट patient|पेशेन्ट patient|नेम name|एज age|फोन phone|मोबाइल mobile|नंबर number|नम्बर number
न्यू new|ओपन open|क्लोज close|स्टार्ट start|स्टॉप stop|एंड end|हेलो hello|हैलो hello|प्लीज please|चेक check|नेक्स्ट next|लास्ट last|टाइम time
डे day|डेज days|वीक week|मंथ month|ईयर year|ईयर्स years|मॉर्निंग morning|नाइट night|फूड food|कोल्ड cold|हॉट hot|वॉटर water|वाटर water
ब्लड blood|प्रेशर pressure|बीपी BP|शुगर sugar|डायबिटीज diabetes|डायबिटिक diabetic|थायराइड thyroid|थाइराइड thyroid|अस्थमा asthma
हार्ट heart|प्रॉब्लम problem|प्रोब्लम problem|प्रेग्नेंट pregnant|प्रेगनेंट pregnant|प्रेग्नेंसी pregnancy|टेस्ट test|रिपोर्ट report
फीवर fever|इन्फेक्शन infection|इंफेक्शन infection|ब्लीडिंग bleeding|स्वेलिंग swelling|ब्रश brush|हिस्ट्री history|सर्जरी surgery
ब्रेसेस braces|स्मोकिंग smoking|टोबैको tobacco|तंबाकू tambaku|गुटखा gutkha|क्लीन clean|सेम same|थैंक thank|यू you|गुड good|मेल male
फीमेल female|एड्रेस address|माय my|मी me|आई I|एम am|ऑफ of|ऑफ़ of|द the|ए a|विद with|टूथब्रश toothbrush|ऐड add|एड add|एंटीबायोटिक antibiotic
डिटेल details|डिटेल्स details|कंसल्ट consult|लेफ्ट left|राइट right|मंडे Monday|ट्यूसडे Tuesday|वेडनेसडे Wednesday|थर्सडे Thursday
फ्राइडे Friday|सैटरडे Saturday|संडे Sunday`;

const DICT = new Map<string, string>();
for (const entry of WORDS.split(/[|\n]/)) {
  const [d, l] = entry.trim().split(' ');
  if (d && l && !DICT.has(key(d))) DICT.set(key(d), l);
}
for (const [d, l] of DEVA_WORDS) {
  const k = key(d);
  if (d.includes(' ') || DICT.has(k) || !ENGLISH.has(l)) continue;
  // only a real respelling ("ट्रीटमेंट"), never a translation ("इलाज" → treatment)
  const a = soundKey(d);
  const b = soundKey(l);
  if (UPPER[l] || a === b || (Math.abs(a.length - b.length) <= 1 && (a.startsWith(b.slice(0, 2)) || b.startsWith(a.slice(0, 2))))) DICT.set(k, UPPER[l] ?? l);
}

const PHRASES: Array<[RegExp, string]> = [
  [/आर\s?सी\s?टी/g, 'RCT'], [/ओ\s?पी\s?जी/g, 'OPG'], [/एक्स[\s-]?रे/g, 'X-ray'], [/बी\s?पी(?![ऀ-ॿ])/g, 'BP'],
  [/एम\s?जी(?![ऀ-ॿ])/g, 'mg'], [/एम\s?एल(?![ऀ-ॿ])/g, 'ml'], [/पैन[\s-]?डी(?![ऀ-ॿ])/g, 'Pan D'],
  [/डॉक्टर\s?साहब/g, 'doctor sahab'],
];

const digits = (s: string): string => s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));

/** True if the text has Devanagari letters. */
export const hasDevanagari = (s: string): boolean => DEVA.test(s);

/** "नीचे लेफ्ट में डीप कैरीज़ है" → "Neeche left mein deep caries hai". Other scripts are left alone. */
export function toHinglish(text: string): string {
  if (!text || !DEVA.test(text)) return text;
  let s = digits(text.normalize('NFC'));
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  s = s.replace(/[।॥]/g, '.').replace(/[ऀ-ॿ​-‏]+/g, (w) => DICT.get(key(w)) ?? romanWord(w));
  s = s.replace(/\s+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** A person's name in Latin letters: "रमेश कुमार" → "Ramesh Kumar". */
export function toHinglishName(name: string): string {
  if (!name || !DEVA.test(name)) return name;
  return toHinglish(name).split(' ').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}
