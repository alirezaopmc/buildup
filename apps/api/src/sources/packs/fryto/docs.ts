import type { LocalizedText } from "@buildup/shared";

export interface FrytoDoc {
  topic: string;
  title: LocalizedText;
  content: string;
}

export const FRYTO_DOCS: Record<string, FrytoDoc> = {
  glossary: {
    topic: "glossary",
    title: {
      fa: "واژه‌نامه دامنه فرایتو",
      en: "Fryto Domain Glossary",
    },
    content: `# واژه‌نامه دامنه فرایتو (Fryto Domain Glossary)

- **خالص خرید (Net Spend):** مجموع مبلغ فاکتورهای قطعی و تاییدشده به **تومان (TOMAN)** پس از کسر تخفیف و بدون احتساب سفارش‌های **لغو‌شده (canceled)** و **پیش‌نویس (draft)**.
- **تامین‌کننده (Provider / Supplier):** فروشندگان مواد اولیه رستورانی متصل به سامانه فرایتو شامل فراپخش، پخش بهار، گوشت و پروتئین آریا و سبزیجات تازه مهر.
- **سفارش (Order):** درخواست خرید ثبت‌شده برای یک تامین‌کننده مشخص. فقط سفارش‌های نهایی‌شده در شمارش KPI و روند هفتگی لحاظ می‌شوند.
- **فاکتور (Invoice):** سند مالی صادرشده پس از تحویل کالا با وضعیت‌های \`paid\` (تسویه‌شده)، \`verified\` (تایید مالی) و \`pending\` (در انتظار پرداخت).
- **میانگین مبلغ سفارش (AOV):** حاصل تقسیم خالص خرید بر تعداد سفارش‌های قطعی در بازه انتخاب‌شده.

## Technical Notes
- Currency unit across all Fryto API responses is **TOMAN** (not Rial).
- Timezone is **Asia/Tehran**.
- Canceled and draft orders are strictly excluded from all aggregate KPIs and trend charts.
- All capabilities are read-only (\`mutating: false\`).
`,
  },
  metrics: {
    topic: "metrics",
    title: {
      fa: "تعاریف شاخص‌ها و فرمول‌ها",
      en: "Metric Definitions & Rules",
    },
    content: `# تعاریف شاخص‌ها و فرمول‌ها (Metrics & Rules)

## شاخص‌های کلیدی (kpis.overview)
1. **خالص خرید ماه (Net Spend):** جمع مبلغ سفارش‌های قطعی در بازه زمانی انتخاب‌شده (پیش‌فرض ۳۰ روز). سفارش‌های \`canceled\` و \`draft\` همیشه حذف می‌شوند.
2. **تعداد سفارش‌ها (Completed Orders):** تعداد سفارش‌های تحویل‌شده یا تایید‌شده مالی (بدون لغو و پیش‌نویس).
3. **تعداد تامین‌کنندگان فعال (Active Suppliers):** تعداد تامین‌کنندگانی که حداقل یک سفارش قطعی در بازه زمانی داشته‌اند.
4. **میانگین مبلغ سفارش (Average Order Value):**
   \`AOV = round(netSpend / orderCount)\` (بر حسب تومان).

## روند خرید (orders.trend)
- تجمیع هفتگی بر مبنای ۱۲ هفته گذشته (\`12w\`) با نمایش \`spend\` (تومان) و \`orderCount\` (تعداد).
- در حالت فیلتر تامین‌کننده (\`providerId\`), ارقام به‌صورت قطعی بر اساس سهم آن تامین‌کننده محاسبه می‌شوند.

## Technical Notes
- Snapshot data mode (\`dataMode: "snapshot"\`) indicates deterministic demo snapshot data stamped with an ISO \`asOf\` timestamp.
- Never compute KPIs inside an LLM prompt; always read computed values from the Fryto adapter.
`,
  },
  "pages/providers": {
    topic: "pages/providers",
    title: {
      fa: "راهنمای صفحه تامین‌کنندگان",
      en: "Suppliers Page Guide",
    },
    content: `# راهنمای صفحه تامین‌کنندگان (Providers)

این صفحه امکان مقایسه عملکرد ۴ تامین‌کننده اصلی فرایتو را فراهم می‌کند:

1. **تامین‌کننده فراپخش (\`prov-farapakhsh\`):** مواد خشک، روغن سرخ‌کردنی، سس‌ها و بسته‌بندی.
2. **پخش بهار (\`prov-bahar\`):** لبنیات صنعتی، پنیر موتزارلا، سیب‌زمینی نیمه‌آماده و نان.
3. **گوشت و پروتئین آریا (\`prov-aria\`):** فیله گوساله تازه، سینه مرغ منجمد و فرآورده‌های پروتئینی.
4. **سبزیجات تازه مهر (\`prov-mehr\`):** سبزیجات تازه، قارچ اسلایس و اقلام روزمره آشپزخانه.

## فیلدهای مقایسه‌ای (providers.compare)
- **خالص خرید (تومان):** مجموع خرید قطعی از هر تامین‌کننده در بازه انتخاب‌شده (بدون لغو و پیش‌نویس).
- **سهم از کل خرید (sharePct):** درصد سهم تامین‌کننده از کل خالص خرید بازه.
- **تعداد سفارش (orderCount):** تعداد سفارش‌های نهایی‌شده.
- **نرخ تحویل به‌موقع (onTimeRate):** درصد سفارش‌هایی که در بازه توافق‌شده تحویل داده شده‌اند.
`,
  },
  "pages/transactions": {
    topic: "pages/transactions",
    title: {
      fa: "راهنمای فاکتورها و تراکنش‌ها",
      en: "Invoices & Transactions Guide",
    },
    content: `# راهنمای فاکتورها و تراکنش‌ها (Invoices & Transactions)

## وضعیت‌های فاکتور
- **\`paid\` (تسویه‌شده):** مبلغ فاکتور به طور کامل پرداخت و سند بانکی تطبیق داده شده است.
- **\`verified\` (تاییدشده):** کالا تحویل و فاکتور از نظر واحد مالی تایید شده است.
- **\`pending\` (در انتظار پرداخت):** فاکتور صادر شده و سررسید تسویه آن فعال است.

## قواعد امنیتی و فقط-خواندنی
- بیلدآپ صرفاً دسترسی **فقط-خواندنی (Read-Only)** به فاکتورها و خط زمانی ممیزی دارد.
- هیچ عملیات لغو، حذف، ویرایش مبلغ، ثبت فاکتور جدید یا تایید پرداخت از طریق عامل هوش مصنوعی یا API مجاز نیست.
- واحد نمایشی تمامی مبالغ **تومان (TOMAN)** است و سفارش‌های لغوشده و پیش‌نویس از جمع کل کنار گذاشته می‌شوند.
`,
  },
};

export function getFrytoDoc(topic: string): FrytoDoc | undefined {
  const normalized = topic.trim().replace(/^\/+|\/+$/g, "");
  return FRYTO_DOCS[normalized];
}
