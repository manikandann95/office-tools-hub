export interface TranslatorLanguage {
  code: string; // FLORES-200 code for NLLB-200
  iso: string; // ISO-639-1 / online API code
  label: string;
  nativeName: string;
  group: 'Indian & English' | 'Global';
}

export const TRANSLATOR_LANGUAGES: TranslatorLanguage[] = [
  // Indian & English
  { code: 'eng_Latn', iso: 'en', label: 'English', nativeName: 'English', group: 'Indian & English' },
  { code: 'tam_Taml', iso: 'ta', label: 'Tamil', nativeName: 'தமிழ்', group: 'Indian & English' },
  { code: 'kan_Knda', iso: 'kn', label: 'Kannada', nativeName: 'ಕನ್ನಡ', group: 'Indian & English' },
  { code: 'hin_Deva', iso: 'hi', label: 'Hindi', nativeName: 'हिन्दी', group: 'Indian & English' },
  { code: 'tel_Telu', iso: 'te', label: 'Telugu', nativeName: 'తెలుగు', group: 'Indian & English' },
  { code: 'mal_Mlym', iso: 'ml', label: 'Malayalam', nativeName: 'മലയാളം', group: 'Indian & English' },
  { code: 'ben_Beng', iso: 'bn', label: 'Bengali', nativeName: 'বাংলা', group: 'Indian & English' },
  { code: 'mar_Deva', iso: 'mr', label: 'Marathi', nativeName: 'मराठी', group: 'Indian & English' },
  { code: 'guj_Gujr', iso: 'gu', label: 'Gujarati', nativeName: 'ગુજરાતી', group: 'Indian & English' },
  { code: 'pan_Guru', iso: 'pa', label: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', group: 'Indian & English' },
  { code: 'urd_Arab', iso: 'ur', label: 'Urdu', nativeName: 'اردو', group: 'Indian & English' },

  // Global
  { code: 'spa_Latn', iso: 'es', label: 'Spanish', nativeName: 'Español', group: 'Global' },
  { code: 'fra_Latn', iso: 'fr', label: 'French', nativeName: 'Français', group: 'Global' },
  { code: 'deu_Latn', iso: 'de', label: 'German', nativeName: 'Deutsch', group: 'Global' },
  { code: 'por_Latn', iso: 'pt', label: 'Portuguese', nativeName: 'Português', group: 'Global' },
  { code: 'ita_Latn', iso: 'it', label: 'Italian', nativeName: 'Italiano', group: 'Global' },
  { code: 'arb_Arab', iso: 'ar', label: 'Arabic', nativeName: 'العربية', group: 'Global' },
  { code: 'zho_Hans', iso: 'zh-CN', label: 'Chinese (Simplified)', nativeName: '简体中文', group: 'Global' },
  { code: 'jpn_Jpan', iso: 'ja', label: 'Japanese', nativeName: '日本語', group: 'Global' },
  { code: 'kor_Hang', iso: 'ko', label: 'Korean', nativeName: '한국어', group: 'Global' },
  { code: 'rus_Cyrl', iso: 'ru', label: 'Russian', nativeName: 'Русский', group: 'Global' },
];

export const TRANSLATION_SAMPLES: Array<{ label: string; srcLang: string; text: string }> = [
  {
    label: 'Office Email (EN)',
    srcLang: 'eng_Latn',
    text: 'Please review the updated project schedule and confirm your availability for tomorrow morning’s meeting.',
  },
  {
    label: 'Hindi Sample',
    srcLang: 'hin_Deva',
    text: 'कृपया कल की बैठक से पहले अद्यतन रिपोर्ट साझा करें।',
  },
  {
    label: 'Tamil Sample',
    srcLang: 'tam_Taml',
    text: 'நாளைய கூட்டத்திற்கு முன் புதுப்பிக்கப்பட்ட அறிக்கையைப் பகிரவும்.',
  },
];
