/**
 * Every user-facing string. One locale, so no i18n library — but keeping the strings here
 * rather than inline means adding a second locale later is mechanical instead of an archaeology
 * project.
 */

export const fa = {
  app: {
    name: "مرکز کوچینگ",
    tagline: "برنامه‌ریزی جلسات، اهداف و پرداخت‌ها در یک جا",
  },

  landing: {
    title: "صفحه معرفی",
    subtitle: "یک صفحه عمومی برای معرفی خودتان. اختیاری است و تا زمانی که فعالش نکنید نمایش داده نمی‌شود.",
    enabled: "صفحه معرفی فعال باشد",
    slug: "نشانی کوتاه",
    slugHint: "با این نشانی روی دامنه اصلی در دسترس است: /c/نشانی",
    domain: "دامنه اختصاصی",
    domainHint: "دامنه‌ای که با CNAME به این سرور اشاره می‌کند. بدون //:http و بدون www.",
    headline: "تیتر اصلی",
    intro: "معرفی",
    ctaLabel: "متن دکمه",
    defaultCta: "رزرو جلسه",
    preview: "مشاهده صفحه",
    saved: "صفحه معرفی ذخیره شد.",
    slugTaken: "این نشانی کوتاه قبلاً استفاده شده است.",
    domainTaken: "این دامنه قبلاً برای کوچ دیگری ثبت شده است.",
    domainReserved: "این دامنه، دامنه اصلی برنامه است و قابل استفاده نیست.",
    slugInvalid: "نشانی کوتاه فقط می‌تواند شامل حروف انگلیسی، عدد و خط تیره باشد.",
    domainInvalid: "دامنه معتبر نیست.",
    needsSlug: "برای فعال کردن صفحه، نشانی کوتاه لازم است.",
  },

  nav: {
    dashboard: "میزکار",
    landing: "صفحه معرفی",
    clients: "مراجعان",
    schedule: "برنامه جلسات",
    availability: "زمان‌های در دسترس",
    packages: "بسته‌ها",
    invoices: "صورت‌حساب‌ها",
    portal: "پورتال من",
    book: "رزرو جلسه",
    goals: "اهداف",
    sessions: "جلسات",
    billing: "پرداخت‌ها",
    settings: "تنظیمات",
    signOut: "خروج",
  },

  auth: {
    signIn: "ورود",
    signInTitle: "ورود به مرکز کوچینگ",
    emailLabel: "ایمیل",
    sendMagicLink: "ارسال لینک ورود",
    magicLinkSent: "لینک ورود به ایمیل شما ارسال شد.",
    continueWithGoogle: "ورود با گوگل",
    inviteOnly: "ثبت‌نام آزاد نیست. برای دسترسی باید دعوت‌نامه دریافت کنید.",
    notInvited: "این ایمیل دعوت نشده است. با کوچ خود تماس بگیرید.",
    inviteExpired: "این دعوت‌نامه منقضی شده است.",
    unauthorized: "شما به این بخش دسترسی ندارید.",
    enterCodeInstead: "یا کد ۶ رقمی که برایتان ارسال شده را وارد کنید",
    codeLabel: "کد ورود",
    verifyCode: "ورود با کد",
    invalidCode: "کد نامعتبر یا منقضی شده است.",
    sending: "در حال ارسال…",
    verifying: "در حال بررسی…",
    redirecting: "در حال انتقال…",
  },

  roles: {
    OWNER: "مدیر",
    COACH: "کوچ",
    CLIENT: "مراجع",
  },

  sessionStatus: {
    SCHEDULED: "زمان‌بندی‌شده",
    COMPLETED: "برگزارشده",
    CANCELLED: "لغوشده",
    NO_SHOW: "عدم حضور",
  },

  goalStatus: {
    ACTIVE: "در جریان",
    ACHIEVED: "محقق‌شده",
    DROPPED: "کنارگذاشته",
  },

  invoiceStatus: {
    PENDING: "در انتظار پرداخت",
    PAID: "پرداخت‌شده",
    FAILED: "ناموفق",
    REFUNDED: "بازگردانده‌شده",
  },

  packageStatus: {
    PENDING: "در انتظار پرداخت",
    ACTIVE: "فعال",
    EXPIRED: "منقضی‌شده",
    EXHAUSTED: "تمام‌شده",
  },

  booking: {
    chooseCoach: "انتخاب کوچ",
    chooseDate: "انتخاب تاریخ",
    chooseTime: "انتخاب ساعت",
    noSlots: "برای این بازه زمانی وقت خالی وجود ندارد.",
    confirm: "تأیید رزرو",
    booked: "جلسه شما رزرو شد.",
    slotTaken: "این بازه دیگر در دسترس نیست. لطفاً زمان دیگری انتخاب کنید.",
    noCredit: "اعتبار جلسه ندارید. ابتدا یک بسته تهیه کنید.",
    cancel: "لغو جلسه",
    cancelled: "جلسه لغو شد.",
    creditReturned: "اعتبار جلسه به بسته شما بازگردانده شد.",
    creditForfeited: "به دلیل لغو دیرهنگام، اعتبار این جلسه بازگردانده نشد.",
    meetingLink: "لینک جلسه",
    leadTimeNotice: (hours: string) => `رزرو باید حداقل ${hours} ساعت پیش از شروع انجام شود.`,
    cancellationNotice: (hours: string) =>
      `لغو تا ${hours} ساعت پیش از جلسه، اعتبار را بازمی‌گرداند.`,
  },

  notes: {
    title: "یادداشت‌های جلسه",
    private: "خصوصی (فقط کوچ)",
    shared: "مشترک با مراجع",
    empty: "هنوز یادداشتی ثبت نشده است.",
    add: "افزودن یادداشت",
  },

  goals: {
    title: "اهداف",
    add: "افزودن هدف",
    empty: "هنوز هدفی تعریف نشده است.",
    targetDate: "تاریخ هدف",
    actionItems: "اقدام‌ها",
    addActionItem: "افزودن اقدام",
    dueAt: "مهلت",
    done: "انجام شد",
    noActionItems: "اقدامی ثبت نشده است.",
  },

  packages: {
    title: "بسته‌های جلسات",
    sessionCount: "تعداد جلسات",
    price: "قیمت",
    validity: "اعتبار",
    buy: "خرید بسته",
    remaining: "جلسات باقی‌مانده",
    expiresAt: "انقضا",
    empty: "بسته فعالی موجود نیست.",
  },

  payment: {
    redirecting: "در حال انتقال به درگاه پرداخت…",
    success: "پرداخت با موفقیت انجام شد.",
    failed: "پرداخت انجام نشد.",
    cancelled: "پرداخت توسط شما لغو شد.",
    refId: "شماره پیگیری",
    pending: "پرداخت شما در حال بررسی است. تا دقایقی دیگر نتیجه مشخص می‌شود.",
    unknownAuthority: "تراکنش موردنظر یافت نشد.",
    alreadyProcessed: "این پرداخت پیش‌تر ثبت شده است.",
  },

  common: {
    save: "ذخیره",
    cancel: "انصراف",
    delete: "حذف",
    edit: "ویرایش",
    add: "افزودن",
    back: "بازگشت",
    loading: "در حال بارگذاری…",
    empty: "موردی یافت نشد.",
    error: "خطایی رخ داد. لطفاً دوباره تلاش کنید.",
    from: "از",
    to: "تا",
    date: "تاریخ",
    time: "ساعت",
    status: "وضعیت",
    name: "نام",
    email: "ایمیل",
    phone: "شماره تماس",
    coach: "کوچ",
    client: "مراجع",
    duration: "مدت",
    minutes: "دقیقه",
    hours: "ساعت",
    session: "جلسه",
    day: "روز",
  },

  weekdays: ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"],
} as const;

export type Strings = typeof fa;
