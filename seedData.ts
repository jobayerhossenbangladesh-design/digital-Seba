import type { AppSettings, AppState } from '../types/index.ts';
import { INITIAL_SERVICES } from './services.ts';

export const DEFAULT_PUBLIC_SETTINGS: AppSettings = {
  rechargeNumber: '01868132145',
  adminWhatsapp: '8801868132145',
  announcementText:
    'সকল ডিজিটাল সেবা ২৪/৭ চালু রয়েছে। দ্রুত ডেলিভারির জন্য সঠিক তথ্য দিয়ে অর্ডার করুন এবং প্রয়োজনে হোয়াটসঅ্যাপে যোগাযোগ করুন।',
  announcementTextEn:
    'All digital services are active 24/7. Please submit accurate details for fastest delivery and reach us on WhatsApp if needed.',
  showAnnouncement: true,
  bannerTitle: '',
  bannerTitleEn: '',
  bannerSubtitle:
    'সার্ভার কপি, জন্ম নিবন্ধন, পাসপোর্ট তথ্য, ফেসবুক রিকভারি এবং বিকাশ-নগদ সহায়তা পেতে লগইন বা নতুন অ্যাকাউন্ট তৈরি করুন।',
  bannerSubtitleEn:
    'Log in or create an account for NID Server Copy, Birth Registration, Passport Info, Facebook Recovery, and bKash/Nagad assistance.',
  serviceGuidelines: [
    'সকল ডিজিটাল সেবার অর্ডার ২৪ ঘণ্টাই গ্রহণ করা হয় এবং সাধারণত ১–২৪ ঘণ্টার মধ্যে ডেলিভারি দেওয়া হয়।',
    'অর্ডার কনফার্ম করার আগে এনআইডি, পাসপোর্ট বা জন্ম নিবন্ধনের তথ্য ভালোভাবে যাচাই করে নিন।',
    'ভুল তথ্য দিলে অর্ডার সংশোধন বা রিফান্ড প্রযোজ্য নাও হতে পারে।',
    'সাপোর্টে যোগাযোগ করার সময় অবশ্যই আপনার অর্ডার আইডি (Order ID) উল্লেখ করুন।',
  ].join('\n'),
  serviceGuidelinesEn: [
    'Orders can be placed 24/7 and are typically delivered within 1–24 hours.',
    'Please carefully verify NID, Passport, and Birth Registration details before confirming.',
    'Incorrectly submitted details may not be eligible for modification or refund.',
    'Always keep your Order ID ready when contacting WhatsApp admin support.',
  ].join('\n'),
  supportTagline:
    'দ্রুত, নিরাপদ এবং বিশ্বস্ত ডিজিটাল সেবার নির্ভরযোগ্য মাধ্যম — ২৪/৭ আপনার পাশে।',
  supportTaglineEn:
    'Fast, safe, and trusted digital service platform — by your side 24/7.',
  faqs: [
    {
      id: 'faq-1',
      q: 'ওয়ালেটে টাকা রিচার্জ হতে কতক্ষণ সময় লাগে?',
      a: 'বিকাশ বা নগদ Send Money করার পর সঠিক TrxID দিয়ে রিকোয়েস্ট পাঠালে সাধারণত ৫ থেকে ১৫ মিনিটের মধ্যে ব্যালেন্স যুক্ত করা হয়।',
      qEn: 'How long does wallet recharge approval take?',
      aEn: 'After sending money via bKash/Nagad and submitting the TrxID, your wallet is typically credited within 5–15 minutes.',
    },
    {
      id: 'faq-2',
      q: 'কোনো অর্ডার বাতিল (Cancelled) হলে কি টাকা ফেরত পাব?',
      a: 'হ্যাঁ, কোনো কারণে আপনার অর্ডার সম্পন্ন করা সম্ভব না হলে সম্পূর্ণ টাকা স্বয়ংক্রিয়ভাবে আপনার ওয়ালেটে রিফান্ড হয়ে যাবে।',
      qEn: 'Will I get a refund if an order is cancelled?',
      aEn: 'Yes! If an order cannot be completed and is cancelled, the full fee is automatically refunded to your wallet.',
    },
    {
      id: 'faq-3',
      q: 'জন্ম নিবন্ধন বা জরুরি ডকুমেন্ট কোথায় পাঠাব?',
      a: 'জন্ম নিবন্ধন ও অন্যান্য সেবার প্রয়োজনীয় ডকুমেন্ট আপনার অর্ডার আইডিসহ আমাদের অফিশিয়াল এডমিন হোয়াটসঅ্যাপ নম্বরে পাঠাবেন।',
      qEn: 'Where do I send birth registration or urgent documents?',
      aEn: 'Please send your supporting documents along with your Order ID to our official admin WhatsApp number.',
    },
  ],
};

export const INITIAL_APP_STATE: AppState = {
  language: 'bn',
  users: [],
  currentUserId: null,
  services: INITIAL_SERVICES,
  orders: [],
  recharges: [],
  transactions: [],
  settings: DEFAULT_PUBLIC_SETTINGS,
  adminClaimRequired: false,
  persistenceMode: 'supabase',
};

export function formatBDT(amount: number): string {
  return `${amount.toLocaleString('en-US')}৳`;
}

export function formatDateTimeBn(
  isoString: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  try {
    const d = new Date(isoString);
    return d.toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

export function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}
