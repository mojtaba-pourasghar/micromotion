import React from 'react';

export function ScriptHelp({ kind }: { kind: 'story' | 'explainer' }) {
  return (
    <div className="help">
      <div><code>عنوان: …</code> و <code>قسمت: ۲</code> بالای متن</div>
      <div><code>@نیکا: دختر ۱۰ ساله، روسری زرد، کنجکاو</code> معرفی شخصیت (اختیاری — نقش، سن، ظاهر و صدا از همین تشخیص داده می‌شه)</div>
      <div><code>## کتابخانه | شب | موسیقی: معمایی | محیط: باران | هوا: طوفان</code> صحنه جدید</div>
      {kind === 'story' ? <>
        <div><code>نیکا (متعجب): بین صفحه ۳۱ و ۳۲؟!</code> دیالوگ؛ احساس داخل پرانتز یا خودکار از متن</div>
        <div><code>&gt; آراد به قفسه اشاره می‌کنه.</code> کنش (ژست و حالت خودکار)</div>
        <div><code>[دوربین: کلوزآپ زوم‌این نیکا]</code> · <code>[ژست: آراد | دست‌به‌سینه]</code> · <code>[وسیله: نیکا | سکه]</code> · <code>[ورود: گربه | راست]</code></div>
        <div><code>[عنوان: تیتر | زیرتیتر]</code> · <code>[سوال: … | ۳]</code> · <code>[افکت: coin]</code> · <code>[نوشته: جیرینگ!]</code> · <code>[یادداشت: متن | امضا]</code> · <code>[روز: ۲ از ۷]</code></div>
        <div><code>[فلش‌بک]</code>…<code>[فلش‌بک: پایان]</code> · <code>[هوا: برف]</code> · <code>[موسیقی: حماسی]</code> · <code>[انتقال: نواری]</code> · <code>[مکث: ۱]</code></div>
      </> : <>
        <div>هر خط ساده = گفتار راوی. با <code>*ستاره*</code> کلمه رنگی می‌شه.</div>
        <div><code>[تیتر: بازی *جدید* اومد!]</code> · <code>[تصویر: نام‌فایل | منبع]</code> · <code>[گالری: الف، ب، ج]</code> · <code>[آمار: ۵۰۰+ | جای دیدنی]</code></div>
        <div><code>[چک‌لیست: مزایا: | خلاقیت | بدون تبلیغ]</code> · <code>[ضربدر: بدون امتیاز | بدون مرحله]</code> · <code>[مقایسه: رایگان: الف، ب || پولی: ج، د]</code></div>
        <div><code>[تب: خانه | *مدرسه* | پارک]</code> · <code>[چیپ: …]</code> · <code>[ردیف: ۱; عنوان; توضیح | …]</code> · <code>[سوییچ: خرید درون‌برنامه; قفل والدین; خاموش قفل]</code> · <code>[معرفی: برچسب | تیتر | زیرتیتر | چیپ‌ها]</code> · <code>[پاک]</code> · <code>[پایان: سوال | دکمه]</code></div>
      </>}
      <div className="dim">افکت‌ها: pop, blip, ding, coin, whoosh, boom, hit, sting, paper, footsteps, knock, sparkle, magic, thunder, door, gasp, laugh …</div>
    </div>
  );
}
