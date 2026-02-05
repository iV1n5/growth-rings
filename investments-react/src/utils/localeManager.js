import dayjs from 'dayjs';

const localeCache = new Set();

export const setDayjsLocale = async (locale) => {
  if (localeCache.has(locale)) {
    dayjs.locale(locale);
    return;
  }

  try {
    switch (locale) {
      case 'de':
        await import('dayjs/locale/de');
        break;
      case 'fr':
        await import('dayjs/locale/fr');
        break;
      case 'it':
        await import('dayjs/locale/it');
        break;
      default:
        locale = 'en'; // fallback
    }
    
    localeCache.add(locale);
    dayjs.locale(locale);
  } catch (error) {
    console.warn(`Failed to load locale ${locale}`);
    dayjs.locale('en');
  }
};
