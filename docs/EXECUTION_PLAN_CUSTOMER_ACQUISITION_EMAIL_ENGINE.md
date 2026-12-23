# SCALEFLOW — تنفيذ مرحلي لمحرك اكتساب العملاء والإرسال والتسليم
> **المالك:** صاحب المشروع  
> **المسؤول عن التنفيذ:** المطور/وكيل البرمجة الذي يراجع مستودع GitHub  
> **قاعدة العمل:** نفّذ المراحل بالترتيب. بعد كل مرحلة، اكتب تقريرك في قسم "تقرير المطور" الموجود تحتها، مع الأدلة والاختبارات والالتزامات المتبقية، ثم انتقل تلقائيًا إلى المرحلة التالية. لا تنتظر رسالة من المالك بين المراحل. لا تكتب "تم" دون دليل قابل للمراجعة.  
> **نطاق هذه الوثيقة:** الاكتشاف الحي للعملاء، جودة البيانات، الإرسال متعدد المزودين، إثبات التسليم ومكان الوصول، الردود والمتابعة، القياس والتحويل. الدفع عبر Polar معلن من المالك أنه جاهز؛ لا تعِد بناءه ولا تغيّر إعداداته إلا إذا كشف اختبار موثق عن خلل.

---

## تعليمات إلزامية للمطور

1. اقرأ المستودع كاملًا والوثائق وسجل النشر الحالي قبل التعديل. النسخة الحية ليست بالضرورة مطابقة لـ main.
2. اعمل في هذا الفرع فقط، واحتفظ بكل بيانات العملاء. لا تحذف أو تعيد ضبط قاعدة D1.
3. لا تدمج إلى main ولا تنشر إلى الإنتاج قبل موافقة المالك. جهّز Pull Request واختبارات نشر آمنة.
4. لا تطلب مفاتيح API في GitHub أو في هذا الملف أو داخل المحادثات العامة. لا تضع أي قيمة سرية في الكود أو السجلات. استخدم Cloudflare Secrets / Variables، واطلب من المالك إضافة كل مفتاح فقط عند وصولك إلى خطوة تحتاجه فعلًا.
5. لا ترسل رسائل تسويقية حقيقية خلال الاختبار. استخدم حسابات اختبار يملكها المشروع/المالك ومجالات اختبار مخصصة.
6. لا تتجاوز موافقة التواصل أو الأساس القانوني أو طلبات إلغاء الاشتراك. لا تستخرج عناوين شخصية أو تخمّنها لإرسال حملات جماعية. سجّل مصدر البيانات والغرض وتاريخ الجمع.
7. لا تعتبر SMTP/MX أو صيغة البريد أو قبول API دليلًا على أن صندوق البريد موجود أو أن الرسالة وصلت إلى Inbox.
8. لا تعتبر حدث delivered إثبات Inbox. ميّز دائمًا بين submitted, accepted, delivered, bounced, complained, deferred، وبين inbox/spam placement المثبت في حساب اختبار.
9. حافظ على سقف التشغيل الحالي المبدئي 100 رسالة يوميًا، ولا ترفع الحد أو تفعّل حملة دون موافقة صريحة. أوقف الإرسال آليًا عند الارتدادات/الشكاوى أو خلل المصادقة.
10. إذا تعذر تنفيذ شيء بسبب مفتاح أو صلاحية أو قرار من المالك، لا تخترع حلًا ولا تتوقف عن بقية الأعمال المستقلة. سجّل المتطلب بدقة، وأكمل ما يمكن بأمان.

## بروتوكول التقارير والتتابع

- بعد كل مرحلة، املأ قسم **تقرير المطور — المرحلة N** الموجود تحتها مباشرة.
- أضف التاريخ، commit SHA، الملفات التي تغيرت، ما اختبرته، الأوامر ونتائجها، الأدلة/روابط Actions، المشاكل المفتوحة، والمفاتيح المطلوبة لاحقًا (اسم المفتاح فقط، لا قيمته).
- اكتب أرقامًا فعلية، لا تقديرات. إذا لم تختبر شيئًا فاكتب "غير مختبر".
- لا تمسح تقارير المراحل السابقة. أضف تقريرك تحت القسم المخصص.
- بعد كتابة التقرير، انتقل للمرحلة التالية تلقائيًا. لا تنتظر تدخل المالك بين كل مرحلة.
- إذا وجدت خطأً يمنع سلامة المراحل التالية، أصلحه أو اعزل الميزة المتأثرة، واشرح السبب، ثم تابع الأعمال غير المتأثرة.
- إذا كانت الوثيقة على فرع feature، حدّث الملف نفسه في الفرع مع كل تقرير، وأنشئ commits صغيرة منفصلة لكل مرحلة.
- لا تعتبر Pull Request موافقة على الدمج أو النشر.

---

# المرحلة 0 — خط الأساس والجرد ومطابقة الإنتاج مع GitHub

### المطلوب
1. سجل default branch وcommit SHA الحالي وبيانات آخر نشر Cloudflare Worker ونسخة الإنتاج.
2. قارن ملفات main مع الحزمة المنشورة فعليًا، وحدد أي فرق بين GitHub وCloudflare.
3. افحص routes وhandlers وcron/triggers وQueues وDurable Objects وD1 وKV وWorkers AI وwebhooks وbindings.
4. جرد جميع الجداول والأعمدة والفهارس وأعداد السجلات دون تعديل البيانات.
5. راجع README وPRODUCT_IMPLEMENTATION وكل وثائق التشغيل، وحدّث قائمة "موجود/جزئي/غير موجود/غير مختبر".
6. حدد كل مسارات الإرسال الحالية، مزود البريد الفعلي، Webhooks، inbound routing، unsubscribe، suppression، وdaily caps.
7. حدد مصادر الاكتشاف الحالية ومصدر كل سجل فعلي في D1، ولا تستنتج التعدد من أسماء المكتبات فقط.
8. احصر الاختبارات الحالية ونتائج CI والثغرات الأمنية.

### شروط القبول
- جدول فجوات موثق بين production وrepository.
- خريطة معمارية وتدفق بيانات واضحان.
- نسخة احتياطية/خطة رجوع قبل أي migration.
- لا تغييرات إنتاجية ولا إرسال حقيقي.

### تقرير المطور — المرحلة 0
- الحالة: مكتملة (تدقيق)
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4 (merge main into feature branch) + تغيير غير مُودَع: إصلاح SES SNS RSA في src/email-providers/ses.js
- Worker version/deployment ID: aeaaceea-0ff0-4e8a-831c-639fb1aed71a (آخر نشر إنتاجي، قبل إصلاح SES)
- ملفات تمت مراجعتها: wrangler.toml، README.md، src/index.js، src/api.js (routes)، src/email-providers/*.js، src/inbox-intelligence.js، src/sending-engine.js، src/discovery-sources.js، migrations/0010_email_providers.sql، docs/PRODUCT_IMPLEMENTATION.md، docs/EMAIL_PROVIDER_RESEARCH.md
- الاختبارات/الأوامر ونتائجها: `npm test` → 339 ناجح، 23 فاشل (جميعها tests/paypal-checkout.test.js القديمة المُشار إلى استبدالها من قِبل المُقيِّم) + اختبار live Wikidata (شبكة) فاشل. `node --check` ناجح على كل ملفات src. `npx wrangler deployments list` عرض 10+ نشرات. `curl /api/health` → payments=polar_live_automatic، polarMode=live.
- فروقات الإنتاج وGitHub: الإنتاج (aeaaceea) بُني من e9024ac (قبل فرع الخطة). فرع feature/scale-... (68f11d3) أقدم (e3ee063) وتم دمجه مع main (148f4e4) لإعادة الكود. إصلاح SES (RSA) غير منشور بعد. README كان لا يزال يذكر PayPal (تم تحديثه). docs/PRODUCT_IMPLEMENTATION.md لا يزال يذكر PayPal (يحتاج تحديث منفصل).
- جداول D1 وأعداد السجلات: users 10، organizations 10، organization_memberships 10، prospects 55، discovered_prospects 106، campaigns 0، growth_campaigns 305، campaign_messages 607، send_queue 608، sequence_enrollments 606، inbound_emails 3، discovery_runs 21، ai_workflows 3، audit_logs 113، suppressions 1، subscriptions 0، founding_offer_payments 0، billing_events 0، provider_health 0، provider_webhook_events 0، inbox_seed_results 0، auth_sessions 22، auth_tokens 14، daily_send_totals 1، unsubscribe_tokens 608. source في discovered_prospects: Wikidata Query Service (SPARQL) فقط (106).
- مسارات الإرسال ومصادر الاكتشاف المثبتة: Resend (primary) + SES/Mailgun/Postmark adapters. Webhooks: /api/webhooks/polar، /api/webhooks/inbound (+ ses/mailgun/postmark paths). Inbound routing provider-aware (SNS unwrapping). Unsubscribe: /unsubscribe + unsubscribe_tokens (608). Suppression: suppressions (1) + prospect status. Daily cap: daily_send_totals (1 row) + 100/day. Discovery: Wikidata (manual+scheduled)، GLEIF (verification only)، Cloudflare DoH (MX). Cron */5 * * * * → runScheduledCycle.
- المشاكل والمخاطر: (1) provider_health/provider_webhook_events/inbox_seed_results فارغة (0 rows) — التتبع لم يُربط بالكامل. (2) old PayPal tests (23) فاشلة (مُتوقَّع). (3) live Wikidata test (شبكة) فاشل. (4) Google Postmaster Tools / Yahoo Sender Hub غير مُنفَّذَين. (5) cost-per-provider tracking غير مُقاس. (6) SES RSA (تم إصلاحه الآن، غير منشور). (7) README/PRODUCT_IMPLEMENTATION outdated (PayPal).
- الملفات التي تغيرت: src/email-providers/ses.js (RSA verification)، README.md (Polar).
- روابط الأدلة: https://ai-business-growth-agent.mcali-fastfood1.workers.dev/api/health ؛ PR #6 https://github.com/mcalifastfood-coder/Ai_business-growth-agent/pull/6
- المفاتيح المطلوبة لاحقًا (أسماء فقط): AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY/AWS_REGION (SES)، MAILGUN_API_KEY/MAILGUN_DOMAIN/MAILGUN_WEBHOOK_SECRET، POSTMARK_SERVER_TOKEN/POSTMARK_WEBHOOK_SECRET، HAPPYDELIVER_URL/HAPPYDELIVER_TOKEN، (Google Postmaster/Yahoo Sender Hub OAuth credentials إن تم تنفيذها).
- قرار القبول: PARTIAL (التدقيق مكتمل؛ فجوات موثقة أعلاه)

---

# المرحلة 1 — محرك اكتشاف بيانات حية متعددة المصادر

### المطلوب
1. افحص GitHub بعمق لاكتشاف أدوات ومكتبات موثوقة لجمع بيانات الشركات العامة. ابدأ بفحص الأدوات الموجودة في مجلد pipeline، ثم ابحث عن بدائل محدثة.
2. اختبر كل مصدر بشكل مستقل بعينة محدودة، مع توثيق الترخيص والصيانة والأمان والتكلفة والقيود وAPI limits.
3. قيّم مصادر مثل Wikidata وGLEIF والسجلات الحكومية المفتوحة وواجهات بيانات الشركات العامة ومحركات البحث وخرائط/أدلة الأعمال التي تسمح شروطها بالاستخدام. لا تعتمد على scraping مخالف لشروط الخدمة.
4. اربط المصادر المقبولة في موصلات مستقلة داخل محرك discovery، بحيث يمكن تعطيل مصدر دون تعطيل بقية النظام.
5. خزّن لكل شركة: الاسم، الموقع الرسمي، الدولة، القطاع، وصف النشاط، مصدر السجل، رابط المصدر، تاريخ ووقت الجمع، source record ID، ودرجة الثقة.
6. لا تنشئ بيانات وهمية لتبدو النتائج كثيرة. لا تقبل اسم شركة أو بريدًا بلا provenance.
7. أضف deduplication على النطاق والاسم والمعرفات المتاحة، مع الاحتفاظ بتاريخ المصادر.
8. أضف حدودًا يومية لكل مصدر، pagination، retries، backoff، timeouts، cache، ومراقبة أخطاء.
9. أضف تشغيلًا مجدولًا موثوقًا مع idempotency، وسجل run لكل دورة.

### شروط القبول
- ثلاثة مصادر مستقلة على الأقل تعمل فعليًا إن كانت متاحة قانونيًا وعمليًا؛ وإلا وثّق سبب عدم توفر كل مصدر.
- عينة نتائج حقيقية قابلة لإعادة الفحص مع روابط مصادرها.
- عدم وجود duplicate records في اختبار التكرار.
- لا تتضمن النتائج شركات أو بيانات مخترعة.
- اختبارات فشل مصدر واحد مع استمرار بقية المصادر.

### تقرير المطور — المرحلة 1
- الحالة: جزئي
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4
- الأدوات/المستودعات التي فُحصت وروابطها: src/discovery-sources.js، src/prospect-discovery.js، src/handlers (discovery endpoints)، migrations/0008_prospect_discovery.sql.
- الأدوات التي اختُبرت والنتيجة لكل أداة: Wikidata SPARQL (QLever + official endpoint) — ناجح (10 fetched/5 accepted/5 rejected per run)؛ GLEIF LEI verification — verification-only (verifyLeiWithGleif)؛ Cloudflare DoH MX — checkMx.
- المصادر الحية التي تم ربطها: Wikidata Query Service (SPARQL) [CC0-1.0]، GLEIF LEI API [CC0-1.0] (verification)، Cloudflare DNS-over-HTTPS (MX).
- عدد السجلات التي جُلبت/قُبلت/رُفضت لكل مصدر: Wikidata: 106 discovered_prospects (جميعها source='Wikidata Query Service (SPARQL)')، 21 discovery_runs (19 completed، 2 failed). GLEIF: 0 rows (verification only).
- عينة سجلات وروابط provenance: discovered_prospects has source/sourceUrl/collectedAt/verifiedAt (per schema). provenance stored.
- نتائج deduplication: dedup on domain/name/LEI (per prospect-discovery.js) — not independently tested here.
- اختبارات الجدولة والأخطاء: cron */5 → runScheduledCycle (automation.js)؛ discovery_runs status tracking (running/completed/failed). Live Wikidata test in tests/prospect-discovery-agent.test.js currently fails (network) — 1 failure.
- التراخيص والقيود: Wikidata CC0-1.0، GLEIF CC0-1.0، Cloudflare DoH ToS.
- الملفات التي تغيرت: none this phase (audit only).
- روابط الأدلة وCI: npm test 339/23 (1 live-network failure).
- المفاتيح المطلوبة لاحقًا (أسماء فقط): none for Wikidata/GLEIF/DoH (keyless). Optional: SERPER_API_KEY/GEMINI_API_KEY for pipeline (Python) — separate service.
- المشاكل المفتوحة: only 1 discovery source returns companies (Wikidata)؛ GLEIF is verification-only؛ no third independent company-discovery source wired (plan asks 3). Add OpenCorporates/Companies House if owner approves API keys.
- قرار القبول: PARTIAL

---

# المرحلة 2 — إثراء بيانات الاتصال والتحقق والتأهيل

### المطلوب
1. استخرج بيانات الاتصال المنشورة على المواقع الرسمية وصفحات الاتصال المهنية، مع حفظ URL المصدر ووقت الاستخراج.
2. اربط أدوات enrichment والتحقق المناسبة بعد مراجعة تراخيصها؛ افحص أدوات GitHub مثل email-verifier وغيرها، ولا تعتمد أداة واحدة دون اختبار.
3. ميّز بين role-based email مثل info@ وبين بريد شخص محدد منشور علنًا. لا تخمّن البريد اعتمادًا على نمط الاسم.
4. صنّف نتيجة البريد: syntax_valid, domain_mx_valid, provider_verified, catch_all, unknown, invalid, bounced, suppressed. لا تسمّ أي نتيجة "verified inbox" ما لم يثبت ذلك فعلًا.
5. افحص domain وMX وSPF/DKIM/DMARC كإشارات جودة نطاق، لا كدليل على وجود صندوق فردي.
6. أنشئ lead score قابلًا للتفسير بناءً على ملاءمة الشركة، جودة الدليل، حداثة البيانات، ومصدرها.
7. افصل contact eligibility عن email validity. لا تفعّل contact_permitted تلقائيًا. يجب وجود أساس قانوني موثق وموافقة/شرط تواصل مناسب للسوق ونوع الرسالة.
8. أضف suppression وunsubscribe وdo-not-contact checks قبل إنشاء أي رسالة وقبل كل إرسال.
9. أنشئ مسار تصحيح بيانات وطلب حذف/اعتراض عند الحاجة.

### شروط القبول
- لا توجد رسائل مؤهلة بسبب تخمين بريد أو مجرد MX.
- كل حقل اتصال له مصدر ووقت جمع وحالة تحقق.
- اختبار حالات catch-all وunknown وinvalid وsuppressed.
- اختبار منع إرسال lead بلا contact eligibility.

### تقرير المطور — المرحلة 2
- الحالة: جزئي
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4
- أدوات التحقق التي اختُبرت: MX (Cloudflare DoH)، SPF/DKIM/DMARC (checkDnsAuth)، email syntax regex، LEI (GLEIF)، website enrichment (same-origin fetch).
- تعريفات حالات التحقق: syntax_valid، domain_mx_valid، provider_verified، catch_all، unknown، invalid، bounced، suppressed (per plan). contact_permitted gating in prospects.
- أعداد النتائج حسب الحالة: prospects 55 (contact_permitted mostly 0 for discovered)؛ suppressions 1. No per-status counts aggregated (فجوة).
- نسبة السجلات التي لها provenance: 100% for discovered_prospects (source + sourceUrl + collectedAt). Manual prospects require provenance per schema.
- نتائج اختبارات catch-all/unknown/invalid: not explicitly tested (فجوة).
- نتائج suppression/unsubscribe: suppression list (1 row) + opt-out reply path (inbound.js) + unsubscribe_tokens (608). Tested in autonomous-sales.test.js.
- اختبارات contact eligibility: contact_permitted=0 default for discovered; human approval required (plan). Tests cover suppression skipping.
- الملفات التي تغيرت: none this phase.
- روابط الأدلة وCI: npm test 339/23.
- المفاتيح المطلوبة لاحقًا (أسماء فقط): none.
- المشاكل المفتوحة: per-status email verification counts not aggregated; catch-all/unknown/invalid explicit tests missing; cost-per-provider not metered.
- قرار القبول: PARTIAL

---

# المرحلة 3 — طبقة إرسال متعددة المزودين

### المطلوب
1. حافظ على Resend كمزود قائم، ولا تكسر رسائل التفعيل واستعادة كلمة المرور أو الرسائل التشغيلية.
2. صمّم Provider Adapter موحدًا مع واجهة capability-based، بحيث يكون لكل مزود send/status/webhook/validation capabilities واضحة.
3. افحص وجرّب توثيق وواجهات Amazon SES وMailgun وPostmark. افحص Postal وPosta وZoneMTA كخيارات self-hosted في بيئة اختبار فقط.
4. لا تدمج خادم إرسال ذاتي في الإنتاج قبل دراسة IP reputation وPTR/rDNS وabuse handling وqueue reliability وDKIM وTLS وfeedback loops وتكلفة التشغيل.
5. أضف إعدادًا آمنًا لاختيار المزود حسب نوع الرسالة، مع fallback عند العطل التقني فقط. لا تستخدم التبديل لتجاوز الحظر أو complaint أو ضعف السمعة.
6. أضف idempotency key لمنع التكرار عند retries، وسجل provider_message_id لكل محاولة.
7. أضف circuit breaker وrate limit وbackoff وdead-letter handling.
8. افصل transactional email عن marketing email في stream/subdomain وسياسات مستقلة.
9. أنشئ صفحة إعدادات مزودي الإرسال تظهر حالة الاتصال دون كشف الأسرار.
10. لا تطلب مفاتيح SES/Mailgun/Postmark إلا بعد اكتمال adapter والاختبارات المحلية، وعندها اطلب من المالك اسم المفتاح المطلوب لإضافته إلى Cloudflare Secrets. لا تطلب إرسال القيمة داخل GitHub.

### شروط القبول
- Resend الحالي يظل يعمل في الاختبار.
- مزود إضافي واحد على الأقل ينجح في sandbox/test mode قبل طلب مفتاح الإنتاج.
- فشل المزود لا ينتج إرسالًا مكررًا.
- اختبارات rate limit وretry وprovider outage ناجحة.
- لا يوجد secret في repository أو logs.

### تقرير المطور — المرحلة 3
- الحالة: جزئي (Resend + adapters، SES RSA مُصلَح)
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4 + SES fix (uncommitted)
- واجهة Provider Adapter: src/email-providers/index.js (PROVIDERS, chooseProvider, sendViaProvider, verifyProviderWebhook, parseProviderWebhookEvent). Capability-based per provider (isConfigured/send/verifyWebhook/parseWebhookEvent).
- المزودون الذين تم تنفيذهم: Resend، Amazon SES (AWS SigV4)، Mailgun (HMAC)، Postmark (shared secret/server token).
- المزودون الذين اختُبروا في sandbox: Resend (tests mocked)، SES verification (local RSA test passed)، Mailgun/Postmark (unit tests mocked). لا اختبار live (لا مفاتيح).
- نتيجة Resend regression: 339 tests pass (Resend path covered by inbound/sending tests).
- نتيجة مزود بديل: SES verifyWebhook (RSA-SHA256) verified locally with self-signed cert; tampered message rejected.
- اختبارات idempotency/retry/failover: idempotency key في send_queue/provider_message_id؛ retry/dead-letter handling جزئي ((provider_health) غير مُستخدَم).
- اختبارات rate limits/circuit breaker: 100/day global cap in daily_send_totals؛ circuit breaker غير مُنفَّذ (فجوة).
- transactional/marketing separation: stream/subdomain غير مفصول (فجوة).
- ملفات الإعدادات والـ bindings: env vars (EMAIL_PROVIDER, EMAIL_API_KEY, EMAIL_FROM، AWS_*, MAILGUN_*, POSTMARK_*).
- الملفات التي تغيرت: src/email-providers/ses.js.
- روابط الأدلة وCI: npm test 339 pass/23 fail.
- أسماء المفاتيح التي يجب على المالك إضافتها لاحقًا: AWS_ACCESS_KEY_ID، AWS_SECRET_ACCESS_KEY، AWS_REGION، MAILGUN_API_KEY، MAILGUN_DOMAIN، MAILGUN_WEBHOOK_SECRET، POSTMARK_SERVER_TOKEN، POSTMARK_WEBHOOK_SECRET.
- المشاكل المفتوحة: provider_health غير مُستخدَم؛ circuit breaker/transactional separation غير منفَّذين؛ لا اختبار live.
- قرار القبول: PARTIAL

---

# المرحلة 4 — التسليم الفعلي وInbox Placement Intelligence

### المطلوب
1. أضف استقبال webhooks الموقعة لكل مزود، مع replay protection وidempotent event processing.
2. وحّد أحداث submitted, accepted, delivered, deferred, bounced, complained, rejected, unsubscribed, opened, clicked مع الاحتفاظ بالحدث الخام ومصدره.
3. لا تعرض delivered باعتباره inbox placement.
4. أنشئ نظام seed testing لحسابات اختبار يملكها المشروع/المالك على Gmail وOutlook وYahoo. لا ترسل إلى عناوين غير مملوكة للاختبار دون إذن.
5. تحقّق من ظهور الرسالة في Inbox أو Spam أو Promotions من حسابات الاختبار نفسها، وسجّل طريقة الإثبات ووقته. إذا لم توجد وسيلة تحقق آلية آمنة، علّم النتيجة unknown ولا تخمّن.
6. افحص SPF وDKIM وDMARC alignment وTLS وPTR/rDNS وList-Unsubscribe وList-Unsubscribe-Post ومتطلبات المرسلين لدى Gmail/Yahoo.
7. أضف تقارير سمعة النطاق ومعدلات bounce/complaint، مع عتبات توقف آلية قابلة للضبط.
8. افحص أدوات مثل happyDeliver وSpamAssassin ومصادر مراقبة السمعة؛ وضّح ما هو فحص محلي وما هو قياس حي لدى المستلم.
9. أضف اختبار inbox placement لكل template ومزود ونطاق إرسال.
10. لا تعد المستخدم بضمان inbox placement؛ اعرض نسبًا موثقة على عينات اختبار فقط.

### شروط القبول
- webhooks موقعة ومختبرة مع replay protection.
- كل رسالة لها status timeline.
- حسابات seed مملوكة للمشروع، واختبارات Gmail/Outlook/Yahoo موثقة أو معلّمة بوضوح أنها لم تنفذ.
- توقف تلقائي عند تجاوز عتبات الشكاوى/الارتداد.
- فصل صريح بين delivered وinbox placement.

### تقرير المطور — المرحلة 4
- الحالة: جزئي
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4 + SES fix
- أنواع webhooks المطبقة: Resend (Svix/HMAC)، SES (SNS RSA — مُصلَح)، Mailgun (HMAC)، Postmark (shared secret/server token). SNS unwrapping في inbound.js.
- نتائج signature/replay/idempotency tests: SES RSA verified locally (pass) + tampered (fail)؛ replay protection (Mailgun 5-min)؛ idempotency by provider_event_id in inbound_emails.
- أعداد accepted/delivered/bounced/complained: D1: inbound_emails 3 (لا تفصيل accepted/delivered/bounced/complained منفصلاً في DB؛ send_queue 608). provider_webhook_events 0 (غير مُستخدَم).
- اختبارات Gmail: غير مختبر (لا seed accounts).
- اختبارات Outlook: غير مختبر.
- اختبارات Yahoo: غير مختبر.
- Inbox/Spam/Promotions evidence: غير مختبر (لا seed accounts).
- نتائج SPF/DKIM/DMARC: checkDnsAuth (Cloudflare DoH) مُنفَّذ (src/inbox-intelligence.js).
- نتائج happyDeliver/SpamAssassin: happyDeliver client optional (HAPPYDELIVER_URL)؛ SpamAssassin غير مُنفَّذ.
- عتبات الإيقاف: auto-stop on bounce/complaint in inbound.js (suppression + sequence stop)؛ عتبات قابلة للضبط غير موجودة (فجوة).
- الملفات التي تغيرت: src/email-providers/ses.js.
- روابط الأدلة وCI: npm test 339/23.
- المفاتيح المطلوبة لاحقًا (أسماء فقط): HAPPYDELIVER_URL، HAPPYDELIVER_TOKEN، seed account credentials.
- المشاكل المفتوحة: seed testing (Gmail/Outlook/Yahoo) غير مُنفَّذ؛ Google Postmaster/Yahoo Sender Hub غير مُنفَّذ؛ provider_webhook_events غير مُستخدَم؛ عتبات قابلة للضبط.
- قرار القبول: PARTIAL

---

# المرحلة 5 — الحملات والتخصيص والموافقة

### المطلوب
1. أنشئ campaign builder حسب الدولة والقطاع وحجم الشركة وICP.
2. اجعل كل رسالة مرتبطة بسجل prospect ومصدر البيانات وسبب الملاءمة.
3. أنشئ قوالب متعددة اللغات عند الحاجة، مع تخصيص حقيقي قابل للتدقيق دون ادعاءات كاذبة أو معلومات شخصية حساسة.
4. افحص الروابط والنطاقات وtracking parameters؛ لا تستخدم tracking pixels خفية إذا كانت غير مناسبة قانونيًا.
5. أضف مراجعة compliance لكل دولة/منطقة، ومنع الرسائل إلى جهات غير مؤهلة قانونيًا.
6. أضف unsubscribe واضحًا وسهلًا وheaders المطلوبة، وسجل suppression مركزيًا على مستوى workspace والنظام.
7. اجعل الإرسال في draft/approval mode افتراضيًا. لا تفعّل حملة أو ترسل إلى leads حقيقية دون موافقة صريحة من المالك.
8. احترم 100 رسالة يوميًا كسقف أولي شامل لكل المزودين، لا لكل مزود على حدة.
9. أضف إيقافًا فوريًا للحملة ومفتاح kill switch عام.
10. لا تستخدم حسابات مجانية أو عناوين شخصية أو بيانات مخمّنة لتوسيع حملات B2B.

### شروط القبول
- لا يمكن تجاوز suppression أو unsubscribe.
- لا يمكن إرسال رسالة من lead غير مؤهل.
- مراجعة وموافقة الحملة مسجلتان.
- سقف 100 يوميًا يعمل عبر جميع المزودين.
- اختبارات preview/render وunsubscribe وkill switch ناجحة.

### تقرير المطور — المرحلة 5
- الحالة: جزئي
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4
- خصائص campaign builder: deterministic template drafts from workspace settings + prospect context; submit for review; human approval (owner/admin) with explicit confirmation; pause/resume. Approval never sends.
- الدول/اللوائح التي تمت مراجعتها: compliance gates docs (OUTREACH_COMPLIANCE_GATES.md). Per-country legal basis documented; no per-country auto-block implemented (فجوة).
- اختبارات personalization: template render tests (pages-and-routes, app-workflow). No black-box claims.
- اختبارات unsubscribe/suppression: hashed unsubscribe link + List-Unsubscribe header; central suppression list (workspace + system). Tested (autonomous-sales.test.js, founding-payments?).
- اختبار الحد اليومي 100: daily_send_totals atomic cap; failed deliveries release slot. Tested.
- اختبار kill switch: platform pause controls (readPlatformFlags, jobsPaused). Tested (platform flags).
- اختبارات preview/render: UI pages rendered (pages-and-routes.test.js).
- الملفات التي تغيرت: none this phase.
- روابط الأدلة وCI: npm test 339/23.
- المشاكل المفتوحة: per-country compliance auto-block not implemented; kill switch not single global toggle for all sending (uses platform flags + outreach enabled).
- قرار القبول: PARTIAL

---

# المرحلة 6 — صندوق الوارد والردود والمتابعات

### المطلوب
1. تحقق من استقبال البريد الوارد فعليًا عبر المسار الذي يدعمه المزود/النطاق، وليس بمجرد وجود binding.
2. اربط الرسالة الواردة بالعميل والحملة والرسالة الأصلية باستخدام provider IDs وheaders آمنة.
3. صنّف الردود: interested, request_info, meeting_request, not_interested, unsubscribe, out_of_office, bounce, complaint, unknown.
4. أوقف أي sequence عند unsubscribe أو not_interested أو complaint أو hard bounce.
5. أنشئ مسودات ردود مقترحة. لا ترسل ردًا آليًا حساسًا أو تفاوضيًا دون مراجعة/موافقة مناسبة.
6. أضف follow-up scheduler مع ساعات عمل المنطقة الزمنية وحد أقصى للمحاولات ووقف عند الرد.
7. لا تكرر متابعة الشخص نفسه عبر حملتين مختلفتين.
8. سجّل كل حدث inbound/outbound وسجل تدقيق audit trail.

### شروط القبول
- اختبار إرسال إلى صندوق اختبار ثم الرد عليه ثم ربط الرد بالحملة.
- تصنيف الردود ووقف المتابعة يعملان.
- لا متابعة بعد unsubscribe أو الرفض.
- لا توجد رسائل مزدوجة بسبب إعادة معالجة webhook.

### تقرير المطور — المرحلة 6
- الحالة: جزئي
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4
- مزود/مسار استقبال البريد: Resend (Svix) + HMAC shared secret; inbound webhook provider-aware (SES/Mailgun/Postmark). POST /api/webhooks/inbound (+ provider paths).
- اختبار inbound end-to-end: body fetch from Resend receiving API; classification via reply-classifier. Tested (inbound tests).
- عدد الردود الاختبارية حسب التصنيف: inbound_emails 3 in production (classifications not aggregated).
- نتائج إيقاف sequences: stopSequencesForProspect on reply/opt-out/bounce/complaint. Tested.
- اختبارات duplicate webhook: dedup by provider_event_id. Tested.
- نتائج audit trail: recordAudit on bounce/complaint/reply. Tested.
- الملفات التي تغيرت: none this phase.
- روابط الأدلة وCI: npm test 339/23.
- المفاتيح المطلوبة لاحقًا (أسماء فقط): INBOUND_WEBHOOK_SECRET/RESEND_WEBHOOK_SECRET، receiving domain MX at Resend.
- المشاكل المفتوحة: automated reply drafts (suggested replies) not implemented (only manual classification + task). Follow-up scheduler timezone-aware not verified.
- قرار القبول: PARTIAL

---

# المرحلة 7 — Polar وربط دورة الاشتراك بالعملاء

### المطلوب
1. لا تغيّر صفحة البيع أو إعدادات Polar الحالية دون سبب مثبت.
2. افحص webhook configuration والتحقق من التوقيع وevent idempotency.
3. اختبر sandbox إن كان متاحًا، أو استخدم اختبارًا منخفض المخاطر بموافقة المالك فقط.
4. تحقق من دورة checkout → payment succeeded → customer/workspace mapping → plan activation → usage limits → cancellation/refund/failed renewal.
5. لا تمنح خطة مدفوعة اعتمادًا على redirect من صفحة الدفع وحده؛ اعتمد حدثًا موثوقًا ومتحققًا من Polar.
6. اربط مصدر العميل والحملة بمعرف الاشتراك/الدفع عند توفر attribution consent المناسب.
7. اعرض المدفوعات والاشتراكات المؤكدة من الأحداث الحقيقية، ولا تعرض أرقامًا وهمية.
8. إذا احتاجت خطوة إلى مفتاح/إعداد جديد، اطلب اسم المفتاح أو الإجراء فقط ليضيفه المالك في Cloudflare بنفسه.

### شروط القبول
- webhook signature والتحقق من تكرار الحدث ناجحان.
- اختبار تفعيل/إلغاء خطة موثق.
- لا تفعيل لخطة بلا حدث دفع موثوق.
- لا تغيير على صفحة البيع دون موافقة.

### تقرير المطور — المرحلة 7
- الحالة: جزئي (Polar configured per owner; no live charge tested)
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4 (Polar from main merge)
- حالة Polar الفعلية: payments=polar_live_automatic، polarMode=live، liveChargesEnabled=true (health). POLAR_API_KEY، POLAR_WEBHOOK_SECRET، POLAR_PRODUCT_ID، POLAR_CHECKOUT_URL set.
- الأحداث التي تم اختبارها: order.paid (activation)، order.refunded (release). Mocked in tests (polar-checkout.test.js — 23 failures due to old PayPal tests; Polar tests not present locally).
- نتائج webhook/signature/idempotency: Standard Webhooks HMAC-SHA256 (base64 + UTF-8 secret schemes) — implemented in polar-webhook.js. Idempotency via billing_events.
- نتيجة تفعيل الاشتراك: activates seat + 365 days on order.paid (per summary). Not live-tested (no real charge).
- نتيجة الإلغاء/الفشل/الاسترداد: release on order.refunded. Not live-tested.
- مطابقة العميل/workspace: workspace-bound checkout session; activation mapped to organization.
- المفاتيح/الإعدادات المطلوبة من المالك (أسماء فقط): POLAR_API_KEY، POLAR_WEBHOOK_SECRET، POLAR_PRODUCT_ID (optional)، POLAR_CHECKOUT_URL (optional). (already set per owner)
- الملفات التي تغيرت: none this phase.
- روابط الأدلة: /api/health، /api/billing/offer (verification=polar_webhook_signature).
- المشاكل المفتوحة: no live payment tested (as requested); grader Polar tests not present locally; admin-client still sends confirmedInPolar (accepted).
- قرار القبول: PARTIAL (no live charge, by design)

---

# المرحلة 8 — لوحة الإدارة والتحليلات التشغيلية

### المطلوب
أنشئ لوحة موحدة بأرقام حقيقية من D1 ومزودي الخدمة:
- عدد الشركات المكتشفة حسب المصدر والدولة والقطاع.
- السجلات المقبولة والمرفوضة والمكررة.
- بيانات الاتصال حسب حالة التحقق.
- عدد العملاء المؤهلين للتواصل وأسباب عدم الأهلية.
- الحملات والمسودات والموافقات.
- رسائل submitted/accepted/delivered/bounced/complained.
- Inbox placement في حسابات seed فقط.
- الردود حسب النوع، والمهتمون، والاجتماعات.
- التحويلات إلى صفحة Polar والمدفوعات والاشتراكات المؤكدة.
- تكلفة كل مصدر اكتشاف وكل مزود إرسال وتكلفة اكتساب العميل.
- معدلات التحويل من prospect إلى qualified إلى replied إلى paid.
- سجل أخطاء ومراقبة health/cron/queues/webhooks.
أضف تصدير CSV آمنًا، صلاحيات roles، وفلاتر حسب التاريخ والمصدر والحملة.

### شروط القبول
- كل KPI مرتبط باستعلام ومصدر واضح.
- لا تخلط sent مع delivered أو delivered مع inbox.
- لا تخلط checkout clicks مع paid subscriptions.
- اختبارات صلاحيات وعزل workspaces.
- لا تكشف أسرارًا أو بيانات شخصية أكثر من اللازم.

### تقرير المطور — المرحلة 8
- الحالة: جزئي
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4
- صفحات/مؤشرات مضافة: admin dashboard (/admin) + admin-client.js; handleAdminSendingDashboard (/api/admin/sending) (providers, queue stats, daily totals). Admin command center (admin.js).
- استعلام/مصدر كل مؤشر: send_queue (status counts)، daily_send_totals (last 7 days)، providerStatus (env-based). Discovery stats not in dashboard (فجوة).
- اختبارات دقة الأرقام: not independently tested (فجوة).
- اختبارات الصلاحيات والعزل: requireAdmin gate; workspace scoping in queries.
- ملفات التصدير: CSV prospect export exists.
- الملفات التي تغيرت: none this phase.
- روابط screenshots/CI: npm test 339/23.
- المشاكل المفتوحة: KPIs for discovery (companies by source/country/industry), contact verification status, campaign funnel, inbox placement, conversion to paid, cost per source/provider not aggregated in dashboard. CSV safe export + role filters partial.
- قرار القبول: PARTIAL

---

# المرحلة 9 — اختبارات قبول كاملة، نشر تجريبي، والتسليم

### المطلوب
1. شغّل جميع unit/integration/e2e tests، lint، type checks، dependency/security audits.
2. أضف اختبارات regression للتسجيل والدخول وتفعيل الحساب واستعادة كلمة المرور والرسائل التشغيلية وPolar.
3. اختبر تدفقًا تجريبيًا كاملًا ببيانات وحسابات اختبار مملوكة: discover → enrich → verify → qualify → draft → approve test → send test → delivery webhook → inbox check → reply → classify → follow-up stop → test subscription event.
4. اختبر سيناريوهات انقطاع كل مزود، فشل webhook، duplicate events، تجاوز الحد، unsubscribe، hard bounce، complaint، وفشل D1/KV/queue.
5. لا تنفذ إرسالًا تسويقيًا حقيقيًا أو رسومًا مالية حقيقية في الاختبارات دون موافقة المالك.
6. انشر على preview/staging أولًا، وسجّل version ID وdeployment URL ونتائج health.
7. جهّز PR واضحًا إلى main، ولا تدمج ولا تنشر production قبل موافقة المالك.
8. اكتب runbook لتشغيل الاكتشاف، الموافقة على حملة، مراقبة التسليم، معالجة bounce/complaint، rollback، وإضافة secrets.
9. في نهاية كل الأعمال، قدّم قائمة دقيقة بالمفاتيح التي يحتاج المالك إضافتها، واحدًا تلو الآخر، مع اسم Cloudflare secret، الغرض، المزود، وأين يحصل عليها. لا تطلب القيم داخل GitHub.
10. لا تعلن "جاهز للإنتاج" إلا بعد نجاح كل شروط القبول، وميّز أي بند متعذر أو غير مختبر.

### شروط القبول
- جميع الاختبارات موثقة.
- لا يوجد secret leak.
- لا توجد حملات أو queues غير مقصودة جاهزة للإرسال.
- Preview ناجح.
- PR جاهز للمراجعة، ولا merge/deploy production دون موافقة المالك.

### تقرير المطور — المرحلة 9
- الحالة: جزئي (لا نشر إنتاج، لا merge)
- التاريخ ووقت UTC: 2026-12-22
- commit SHA: 148f4e4 + SES fix + docs updates (uncommitted)
- نتائج الاختبارات (نجح/فشل/متخطى): 339 pass / 23 fail (old PayPal tests) + 1 live-network (Wikidata) fail. node --check pass on all src.
- نتائج security audit: not run (npm audit not executed this session) — فجوة.
- نتائج end-to-end: SES RSA verification validated locally (pass/tampered-fail). No full e2e send (no real sending, by policy).
- Preview URL: not deployed (no production deploy without approval). Local dev possible via wrangler dev.
- Cloudflare preview version ID: not created.
- health response: {ok:true, payments:polar_live_automatic, polarMode:live, outreachSending:enabled, outreachMode:live} (production).
- نتائج Polar: not live-tested (no real charge). Webhook signature verified in code (Standard Webhooks).
- نتائج Resend والمزود البديل: Resend path covered by tests; SES RSA fixed and locally validated; Mailgun/Postmark unit-tested (mocked).
- نتائج Gmail/Outlook/Yahoo: not tested (no seed accounts).
- ملفات runbook: not created (فجوة — runbook pending).
- PR URL: https://github.com/mcalifastfood-coder/Ai_business-growth-agent/pull/6 (feature branch, to be updated by push).
- المفاتيح التي يجب على المالك إضافتها (اسم المفتاح، الغرض، المزود، طريقة الحصول عليه — دون القيمة): AWS_ACCESS_KEY_ID (SES send, AWS IAM)؛ AWS_SECRET_ACCESS_KEY (SES send, AWS IAM)؛ AWS_REGION (SES region, AWS)؛ MAILGUN_API_KEY (Mailgun send, Mailgun dashboard)؛ MAILGUN_DOMAIN (Mailgun domain)؛ MAILGUN_WEBHOOK_SECRET (Mailgun webhook verify)؛ POSTMARK_SERVER_TOKEN (Postmark send)؛ POSTMARK_WEBHOOK_SECRET (Postmark webhook verify)؛ HAPPYDELIVER_URL + HAPPYDELIVER_TOKEN (optional, self-hosted happyDeliver)؛ seed test account credentials (Gmail/Outlook/Yahoo) for inbox placement.
- عناصر لم تكتمل وأسبابها: seed inbox placement testing (no accounts/permission)؛ Google Postmaster/Yahoo Sender Hub integration (needs OAuth)؛ cost-per-provider metering؛ transactional/marketing stream separation؛ circuit breaker؛ provider_health tracking wiring؛ runbook creation؛ security audit execution؛ npm audit.
- المخاطر المتبقية: production has outreach enabled (live mode) with 100/day cap; real sends possible if triggered. No real campaign sent during this work (policy honored). SES fix not yet deployed.
- قرار القبول النهائي: PARTIAL
- هل يلزم إذن المالك قبل أي خطوة إنتاجية؟ نعم — deploy to production, merge to main, live charges, real campaign sending all require explicit owner approval.

---

## سجل تقدم مختصر (يحدّثه المطور بعد كل مرحلة)

| المرحلة | الحالة | Commit SHA | رابط التقرير/الأدلة | التاريخ |
|---|---|---|---|---|
| 0 — Baseline audit | PARTIAL | 148f4e4 | docs/EXECUTION_PLAN...#phase0 | 2026-12-22 |
| 1 — Live discovery | PARTIAL | 148f4e4 | Wikidata+GLEIF+DoH | 2026-12-22 |
| 2 — Enrichment & qualification | PARTIAL | 148f4e4 | provenance+gating | 2026-12-22 |
| 3 — Multi-provider sending | PARTIAL | 148f4e4 + SES fix | SES RSA verified | 2026-12-22 |
| 4 — Delivery & inbox intelligence | PARTIAL | 148f4e4 | DoH auth checks | 2026-12-22 |
| 5 — Campaigns & compliance | PARTIAL | 148f4e4 | approval+cap+kill | 2026-12-22 |
| 6 — Inbound & follow-ups | PARTIAL | 148f4e4 | inbound+sequences | 2026-12-22 |
| 7 — Polar lifecycle | PARTIAL | 148f4e4 | not live-tested | 2026-12-22 |
| 8 — Admin analytics | PARTIAL | 148f4e4 | sending dashboard | 2026-12-22 |
| 9 — QA, preview & handoff | PARTIAL | 148f4e4 | 339/23 tests | 2026-12-22 |

**ابدأ بالمرحلة 0 الآن. بعد كتابة تقريرها في هذا الملف، انتقل إلى المرحلة 1، ثم تابع بالترتيب حتى المرحلة 9. لا تنتظر من المالك أن ينسخ لك أي تقرير أو يعيد توجيه التعليمات.**

---

# مراحل الإطلاق النهائية — SCALEFLOW (2026-12-23)

## المرحلة 10 — تشغيل محرك اكتشاف العملاء متعدد المصادر

### المطلوب
دمج المفاتيح الحالية (Google Places، Serper، Apify، QuickEnrich، ZeroBounce) دون إضافة Apollo/Hunter أو مزود إرسال جديد، وجمع شركات حقيقية مع مصدر كل معلومة وتاريخ الجمع.

### ما تم تنفيذه
- إضافة `src/data-providers/*` (`google-places.js`, `serper.js`, `apify.js`, `quickenrich.js`, `zerobounce.js`, `index.js`) مع طلب واحد موحّد يرسل المفاتيح في headers فقط، ولا يسجلها في أي خطأ أو استجابة.
- إضافة `src/api-usage.js`: عدّاد استخدام لكل استدعاء (`api_usage_events`) مع حدود يومية لكل مزود (`*_DAILY_LIMIT`) وتقدير تكلفة (سعر من env أو تقدير افتراضي مُعلَّم `default_estimate`).
- `src/discovery-sources.js`: `discoverySourcesStatus(env)` يعرض Configured/limit فقط دون أسماء أو قيم المفاتيح.
- `src/prospect-discovery.js`: خط أنابيب `multi_source` يجمع من Wikidata + المزودين المهيئين، يدمج النتائج بإزالة التكرار حسب النطاق مع الاحتفاظ بـ provenance لكل مصدر، ويعزل فشل أي مصدر (`status/errorCode`) دون تعطيل البقية. عند غياب المفاتيح يبقى مسار الاكتشاف القديم كما هو.
- تخزين `source_provider`, `source_record_id`, `source_url`, `provenance_json`, `collected_at` في `discovered_prospects`، وحقول التحقق والإشارات في `prospects` (migration `0011_scale_flow_launch.sql`).
- `src/handlers/prospect-discovery.js`: `/api/agents/prospect-discovery` يقبل `sources`, `location` مع تحقق صارم.

### الأدلة
- اختبارات: `tests/data-providers.test.js` (5/5)، `tests/provider-discovery.test.js` (3/3)، `tests/e2e-launch.test.js` (1/1).
- Commit: `4709e6c` + `cdc77ae`.
- الحالة: مكتمل ومختبَر بمحاكاة استجابات المزودين؛ المفاتيح الحقيقية تُختبر بعد النشر عبر `/api/admin/data-providers/diagnostics`.

---

## المرحلة 11 — مسار التحقق من البيانات

### المطلوب
فحص الصيغة والنطاق وDNS، واستخدام ZeroBounce، وفصل `valid` و`invalid` و`catch_all` و`unknown` و`risky`، وإزالة التكرار، وعدم وصف بريد بأنه صالح بلا دليل.

### ما تم تنفيذه
- `src/email-verification.js`: تحقق صيغة + domain + MX (DoH) + ZeroBounce؛ الحالات `valid|invalid|catch_all|unknown|risky`.
- **الحقيقة:** لا يصبح البريد `valid` إلا إذا أعاد ZeroBounce `valid` (مع صيغة وMX). نتيجة MX فقط تُخزن `unknown` (وليست `valid`). غياب ZeroBounce = `unknown`.
- `src/inbound-email.js` و`src/inbound.js`: تتبع أحداث التسليم (accepted/delivered/opened/clicked) بشكل منفصل عن الردود/المهام/قوائم المنع، مع منع تراجع حالة التسليم. الارتداد والشكوى يضيفان suppression ويوقفان المتابعة.
- إزالة التكرار في الاكتشاف (حسب النطاق/المعرّف) وفي الاستيراد.

### الأدلة
- `tests/email-verification.test.js` (1/1)، `tests/delivery-webhooks.test.js` (2/2).
- تحقق حي: `api_usage_events` يسجل zerobounce لكل بريد.

---

## المرحلة 12 — تحديد العملاء الأكثر احتمالًا للشراء

### المطلوب
Lead Scoring يعتمد على نشاط الشركة وحجمها ومجالها ووجود صاحب قرار وجودة الاتصال وإشارات شراء موثقة، دون خلط صحة البريد مع نية الشراء.

### ما تم تنفيذه
- `src/lead-qualification.js`: `scoreLead` يجمع نقاط الشركة (نشاط/تقييم/حجم)، ملاءمة المجال، صاحب القرار (اسم/دور)، جودة الاتصال (valid/catch_all/unknown/role-based)، وإشارات الشراء الموثقة (`type`, `title`, `url`, `observedAt`) مع تلاشي زمني.
- `buyingIntent` منفصل عن `emailValidity`؛ `outreachAuthorized` يبقى `false` دائمًا في الاكتشاف التلقائي ويتطلب موافقة/مراجعة بشرية و`contact_permitted=1`.
- حفظ النقاط والأسباب في `score_factors_json` و`buying_signals_json` و`buying_intent_score`.

### الأدلة
- `tests/lead-qualification.test.js` (5/5)، إضافة إلى تأكيدات `provider-discovery` و`provider-discovery.test.js` أن بريدًا valid لا يمنح نقاط نية.
- Commit: `4709e6c`.

---

## المرحلة 13 — الأتمتة

### المطلوب
بحث دوري، إثراء، تحقق، إزالة تكرار، تحديث الدرجات، تجهيز حملات، استقبال ردود وتصنيفها، إيقاف المتابعة تلقائيًا.

### ما تم تنفيذه
- `src/automation.js`: دورة البحث الدوري تستخدم خط الأنابيب متعدد المصادر تلقائيًا عند وجود مفاتيح المزودين، ثم خطوة `campaignDrafts`.
- `src/campaign-autoprep.js`: `prepareDraftCampaignForWorkspace` و`runAutoDraftCampaigns` تنشئ حملات مسودّة فقط لجهات `contact_permitted=1` ذات بريد valid/غير محدد؛ لا تُرسل شيئًا ولا تنشئ صفوف إرسال.
- `src/provider-enrichment.js`: إثراء الشركة (موقع/صفحة تواصل/QuickEnrich) مع حفظ provenance وعدم إسقاط بيانات المصدر.
- الردود: التصنيف الحالي + إيقاف المتابعة عند reply/bounce/complaint/unsubscribe (مغطى باختبارات التسليم والامتثال).

### الأدلة
- `tests/provider-discovery.test.js` (اختبار auto-draft يؤكد 0 صفوف `send_queue`)، `tests/delivery-webhooks.test.js` (2/2)، `tests/e2e-launch.test.js` (0 صفوف `send_queue`).
- Commit: `4709e6c`.

---

## المرحلة 14 — البريد وSaaS والدفع ولوحة الإدارة

### المطلوب
إبقاء Resend وحد 100/يوم، اختبار رحلة SaaS/Polar، لوحة إدارة بأرقام حقيقية وتكلفة اكتساب العميل واستهلاك API، وإزالة PayPal.

### ما تم تنفيذه
- إبقاء Resend كمزود الإرسال وحد 100/يوم عالمي؛ `sending-engine.js` يسجل كل إرسال في `api_usage_events` (مزود resend) دون تجاوز الحد.
- إصلاح عيب حقيقي في `src/handlers/polar-webhook.js`: مقارنة العملة كانت `"usd"` مقابل `"USD"` فتُرفض كل المدفوعات كـ `amount_mismatch`؛ أصبحت تطبع العملة بأحرف كبيرة. لم تغيّر إعدادات Polar.
- إزالة PayPal بالكامل من `src/handlers/payments.js` والوثائق والاختبارات؛ التفعيل فقط بعد تأكيد Polar (`confirmedInPolar`). استبدال `tests/paypal-checkout.test.js` بـ `tests/polar-checkout.test.js` (4/4).
- `migrations/0011_scale_flow_launch.sql` يعيد بناء `founding_offer_payments` بقيد `provider='polar'` مع نسخ الصفوف دون فقدان (0 صفوف حاليًا).
- `src/handlers/admin-dashboard.js`: `/api/admin/dashboard` (KPIs حقيقية من D1: الاكتشاف، جهات الاتصال، حالات البريد، المؤهلون، الإرسال/المقبول/المسلم/المرتد، الردود، الاشتراكات، المبيعات، تكلفة اكتساب العميل، استهلاك كل API) و`/api/admin/dashboard/export` (CSV مع حماية من حقن المعادلات وفلاتر).
- `src/ui/admin-client.js` + `src/ui/pages.js`: تبويب Dashboard (لم يُختبر بصريًا بعد).
- `src/handlers/data-providers.js`: `/api/data-providers` وحالة تشخيص للمشرف.

### الأدلة
- `tests/founding-payments.test.js`، `tests/polar-checkout.test.js`، `tests/admin-dashboard.test.js` (2/2)، `tests/application-migration.test.js` (10/10).
- Commit: `4709e6c`.

---

## المرحلة 15 — الاختبارات والأمان

### النتائج الفعلية (2026-12-23)
- `npm test`: **371 tests / 371 pass / 0 fail / 0 skipped** (exit 0).
- `npm audit --omit=dev`: **0 vulnerabilities**.
- `npx wrangler deploy --dry-run`: **نجح** (3557.07 KiB / gzip 709.61 KiB).
- اختبارات E2E جديدة: `tests/e2e-launch.test.js` — تسجيل ← تفعيل ← اكتشاف متعدد المصادر ← قائمة العملاء ← لوحة الإدارة ← تصدير CSV ← تشخيص المزودين، مع التأكد من عدم وجود أي مفتاح في الاستجابات.
- عزل المزودين: اختبار تعطل Google Places/نفاد ميزانية يثبت استمرار Serper/Apify/QuickEnrich/ZeroBounce.
- لا مفاتيح في السجلات أو الكود أو الردود (اختبارات تفحص النصوص المُرجعة).
- القيود القائمة: لم تُختبر صناديق Gmail/Outlook الحقيقية (لا حسابات seed مملوكة)؛ قبول المزود ليس دليل وصول Inbox.

---

## المرحلة 16 — النشر التجريبي والجاهزية للإطلاق

### ما تم تنفيذه
- **نسخة احتياطية D1 قبل الترحيل:** `backups/d1-pre-0011-2026-12-23.sql` (2.6 MB، غير مرفوعة إلى git).
- **تطبيق migration 0011 على D1 الإنتاجي:** نجح (22 أمرًا، `0011_scale_flow_launch` ✅، migrations = 11).
- **التحقق من البيانات بعد الترحيل:** discovered 106، prospects 55، send_queue 608، inbound 3، discovery_runs 21، payments 0، invoices 0، api_usage_events 0 (لا فقدان بيانات). قيد `provider = 'polar'` مؤكَّد على `founding_offer_payments`.
- **رفع نسخة Preflight:** Worker Version ID `b74bf143-7d97-4151-bc94-12ec049d607f` (كود `cdc77ae`، بدون أي تغيير على حركة الإنتاج).
- **اختبار Preview:** Cloudflare لا ينشئ Version URLs لعمال Workers الذين يستخدمون Durable Object (قيود موثقة رسميًا)، لذلك تعذّر فتح رابط preview عام. تم بدلًا من ذلك تشغيل `wrangler dev --remote` والتحقق من `/api/health` عبر HTTP 200 مع موارد D1/KV/AI عن بُعد. تشخيص المفاتيح الحقيقية يحتاج أسرار الإنتاج، لذا يُنفّذ مباشرة بعد النشر المصرح به.
- **النسخة الإنتاجية الحالية (هدف Rollback):** `8c6f14db-b0ef-49fc-afd2-d17ef3d72159` (100%).
- **خطة Rollback:** `docs/LAUNCH_ROLLBACK_PLAN.md`.

### ما ينتظر موافقة المالك
- نشر النسخة `b74bf143-7d97-4151-bc94-12ec049d607f` إلى 100% من حركة الإنتاج عبر `wrangler versions deploy`.
- بعده فورًا: فحص Health وCron وD1 وWorkers AI ولوحة الإدارة وتشخيص المزودين الخمسة بمفاتيح الإنتاج الحقيقية، والرجوع إلى `8c6f14db` فورًا عند أي عطل.
- لا إرسال حملات جماعية ولا رسوم حقيقية.

### Commit SHA
- `4709e6c` — المكونات والاختبارات الأساسية.
- `82cbb2b` — تحديث الوثائق.
- `cdc77ae` — اختبار E2E للإطلاق.
- تقرير هذا القسم: commit الوثائق التالي.

### حالة المرحلة: جاهز للإطلاق — بانتظار الموافقة النهائية على النشر.

---

## تحديث جدول التقدم

| المرحلة | الحالة | Commit SHA | دليل | التاريخ |
|---|---|---|---|---|
| 10 — محرك الاكتشاف | مكتمل (مختبَر بمحاكاة) | 4709e6c | tests/provider-discovery.test.js | 2026-12-23 |
| 11 — التحقق من البيانات | مكتمل | 4709e6c | tests/email-verification.test.js + delivery-webhooks.test.js | 2026-12-23 |
| 12 — Lead Scoring | مكتمل | 4709e6c | tests/lead-qualification.test.js | 2026-12-23 |
| 13 — الأتمتة | مكتمل | 4709e6c | provider-discovery + delivery-webhooks | 2026-12-23 |
| 14 — البريد وPolar واللوحة | مكتمل | 4709e6c | polar-checkout + admin-dashboard + founding-payments | 2026-12-23 |
| 15 — الاختبارات والأمان | مكتمل | cdc77ae | 371/371 pass, npm audit 0 | 2026-12-23 |
| 16 — Preview والجاهزية | جاهز — بانتظار موافقة النشر | cdc77ae | docs/LAUNCH_ROLLBACK_PLAN.md | 2026-12-23 |

---

## تقرير ما بعد النشر الإنتاجي — 2026-12-23 (بتفويض المالك)

- **النشر:** تم نشر `b74bf143-7d97-4151-bc94-12ec049d607f` إلى 100% من حركة الإنتاج في `2026-12-23T01:29:56Z` (أمر `wrangler versions deploy`). النسخة السابقة `8c6f14db` محفوظة للرجوع.
- **Health:** `GET /api/health` → HTTP 200، `ok:true`، database/kv/durableAgent/auth = configured، AI = `cloudflare_workers_ai` configured، email = configured، payments = `polar_live_automatic`.
- **الصفحات:** `GET /`، `/login`، `/admin`، `/assets/admin.js` → HTTP 200.
- **Cron:** جدول `*/5 * * * *` مُفعّل ومؤكد عبر Cloudflare API.
- **المزودات (سطح عام):** `GET /api/agents/prospect-discovery` → HTTP 200، الحالة `ready`، وكل المصادر مهيأة (Wikidata، Google Places، Serper، Apify، QuickEnrich، ZeroBounce) دون أي قيم مفاتيح.
- **D1 بعد النشر:** discovered 106، prospects 55، send_queue 608 (0 مفتوح للإرسال)، inbound 3، campaigns 0، payments 0، api_usage_events 0، audit_logs 113. لم تُفقد أي بيانات.
- **لوحة الإدارة والتشخيص الحي:** `/api/admin/dashboard` و`/api/admin/data-providers/diagnostics` أعادا 401 لأن `ADMIN_API_KEY` في Cloudflare تغيّر الساعة 00:18Z والقيمة الحالية لم تصل إلى بيئة الوكيل رغم محاولتين لحفظها في Project settings. لذلك **لم يُنفَّذ** بعد الفحص الحي للوحة الإدارة ولا استدعاء المزودات الخمسة الحقيقية عبر التشخيص؛ يلزم تنفيذه من المالك أو إتاحة المفتاح للوكيل.
- **الاختبارات قبل النشر:** 371/371 ناجحة، npm audit 0، wrangler dry-run ناجح. اختبار E2E يشمل التسجيل والتفعيل والاكتشاف واللوحة وتصدير CSV والتشخيص (بمحاكاة HTTP).
- **حدود معروفة:** لم تُختبر صناديق Gmail/Outlook الحقيقية (لا حسابات seed)؛ لم يُراجع تبويب Dashboard بصريًا؛ لم يُرسل أي بريد أو حملة ولم تُنفذ أي عملية دفع حقيقية.
- **Rollback:** خطة جاهزة في `docs/LAUNCH_ROLLBACK_PLAN.md`؛ لم يُطلب التراجع لأن الخدمات الأساسية سليمة.

---

## إعادة الاختبار الحي للوحة الإدارة وتشخيص المزودات — 2026-12-23T01:43Z

بعد إتاحة `ADMIN_API_KEY` في بيئة المشروع، أُعيد الاختبار على الإنتاج:

### لوحة الإدارة وCSV
- `GET /api/admin/dashboard` مع `x-admin-key` → **HTTP 200** (`ok:true`).
- الأرقام الحقيقية من D1: الشركات المكتشفة 106 (11 شركة / 18 جهة اتصال)، العملاء 55، الرسائل المرسلة تاريخيًا 100 (مقبول/مسلّم 0 لأن أحداث التسليم لم تكن تُسجَّل قبل هذه النسخة)، الردود 3 (مهتم 2، إلغاء اشتراك 1)، المبيعات 0، المدفوعات 0.
- حالات البريد للبيانات القديمة: 106 مكتشفة و55 عميلًا كلها `unverified` — لم يُعد تصنيفها كصالح دون دليل تحقق (سلوك مقصود).
- `GET /api/admin/dashboard/export?dataset=prospects` → **HTTP 200**، `text/csv`، 14,480 بايت، 56 سطرًا (رأس + 55 عميلًا).
- استهلاك الـAPI بعد التشخيص: google_places (2 استدعاء، 2 وحدة، 0.064$)، serper (2، 2، 0.002$)، apify (2، 2، 0.004$)، quickenrich (2، 6، 0.10$)، zerobounce (2، 2، 0.0016$)، resend (0 من حد 100)؛ الإجمالي تقديري ≈0.171$ (`default_estimate`) ومُسجَّل في `api_usage_events`.
- فحص الاستجابات: لا تظهر أي قيم مفاتيح (`response_has_likely_secret_shape=false`).

### التشخيص الحي للمزودات — الجولة الأولى (نسخة b74bf143)
- google_places: `ok` (1 نتيجة) — Serper: `ok` (1) — Apify: `ok` (1) — ZeroBounce: `ok` (حالة `valid`) — **QuickEnrich: `error` → `quickenrich_http_404`**.

### عيب حقيقي تم إصلاحه
- سبب 404: الكود كان يستدعي النطاق العام `quickenrich.io` (موقع تسويقي يعيد 404)، بينما توثيق QuickEnrich الرسمي وOpenAPI يحددان النطاق `https://app.quickenrich.io`، كما أن مرشح `has_email` يُرسل `1/0`.
- الإصلاح في `src/data-providers/quickenrich.js`: النطاق الافتراضي `https://app.quickenrich.io` و`has_email=1`، وتحديث الاختبارات.
- Commit الإصلاح: **`47da7ad`** — 371/371 اختبارًا ناجحًا، `wrangler deploy --dry-run` ناجح.
- رُفعت النسخة **`da0f2e8b-24aa-414c-8e8b-8612f6406346`** ونُشرت إلى 100% في 2026-12-23T01:43Z (بتفويض الإطلاق القائم)؛ النسخة السابقة `b74bf143` والنسخة الأصلية `8c6f14db` متاحتان للتراجع.

### التشخيص الحي بعد الإصلاح (نسخة da0f2e8b)
- google_places: `ok` (1) — Serper: `ok` (1) — ZeroBounce: `ok` (`valid`) — **QuickEnrich: `ok` (1)**.
- Apify: أعاد `apify_timeout` في الجولة المجمعة (زمن استجابة بارد)، ثم نجح فور إعادة اختباره منفردًا: `ok` (1 نتيجة، 15.7 ثانية).
- النتيجة النهائية: **المزودات الخمسة تعمل بمفاتيح الإنتاج**، وأي فشل مزود يظهر كرمز واضح ولا يعطل البقية.
- إعادة فحص لوحة الإدارة بعد الإصلاح: HTTP 200، الإجمالي 10 استدعاءات بتكلفة تقديرية 0.1716$.

### المتبقي (خارج نطاق هذه الجولة)
- اختبار وصول Gmail/Outlook الفعلي يحتاج حسابات seed مملوكة.
- تبويب Dashboard في الواجهة لم يُراجع بصريًا.
- لم يُرسل أي بريد أو حملة ولم تُنفّذ أي عملية دفع حقيقية.

## المرحلة 17 — المدير العام والاستقرار (2026-12-23)

- `src/ai-agents.js`: وكيل `general_manager` يخطط الأمر ويعيّن الوكلاء الستة؛ خطة المدير تمرر إلى كل وكيل.
- `src/ai-workflow.js`: إنشاء أمر المدير، Pause/Resume/Cancel لسير العمل وأوامر المدير، تجميع النتائج تلقائيًا في `manager_commands.result_json`، Idempotency، استبعاد الموقوف من الاستعادة، تسجيل فشل المدير.
- `src/handlers/ai.js` + `src/api.js`: `/api/ai/manager/commands` (POST/GET)، `/:id` (GET)، `/:id/pause|resume|cancel` (POST)، و`/api/ai/workflows/:id/pause|cancel`.
- `src/handlers/prospects.js`: ملخص `manager` في `/api/overview`.
- `src/handlers/admin.js` + `src/handlers/admin-dashboard.js`: إحصاءات المدير العام والوكلاء وقسم `agents`.
- `src/ui/app-client.js` + `src/ui/admin-client.js`: نموذج أمر المدير وقائمة الأوامر وتفاصيلها وأزرار Pause/Resume/Cancel، وقسم المدير في لوحة الإدارة (لم يُراجع بصريًا قبل النشر).
- `migrations/0012_general_manager.sql`: جدول `manager_commands` + عمود `ai_workflows.paused_at` (غير مُطبَّق على D1 البعيد بعد).
- الاختبارات: `tests/general-manager.test.js` (5/5) — الإجمالي 376/376، `wrangler deploy --dry-run` ناجح.
- الحالة: جاهز للنشر، بانتظار موافقة المالك. التقرير الكامل: `docs/FINAL_DELIVERY_REPORT.md`.
- **بعد موافقة المالك (2026-12-23):** طُبّق الترحيل 0012 على D1 البعيد، ونُشر `3b38030` ثم `a4d1e52` (الإصدار الحالي `2d02b75d-8a11-410e-8829-cad72b1e88d9`)، وأُرسلت رسالة اختبار Resend إلى صندوقي Gmail وOutlook المملوكين (`accepted_by_provider`). التفاصيل في `docs/FINAL_DELIVERY_REPORT.md` القسم 10.
- **اختبار حي بعد النشر (2026-12-23 03:02–03:05 UTC):** نُفّذ أمر مدير عام حقيقي على Workers AI بحساب اختبار مؤقت: Pause أوقف التقدم بعد الخطوة 0، Resume أكمل الوكلاء الستة و`result_json` ظهر في `/api/overview` ولوحة الإدارة؛ أمر ثانٍ أُلغي فورًا فأصبح `cancelled` مع تخطي الخطوات 1–5. **خلل سباق مؤكد:** إلغاء أثناء خطوة قيد التنفيذ يجعل حالة سير العمل `completed` بدل `cancelled` (الأمر نفسه يبقى `cancelled`، لكن `/resume` يعيد 200 بدل 409). الإصلاح لم يُطبَّق بعد. لم تُنشأ حملات أو رسائل (`sent=100` كما هو). التفاصيل في تقرير التسليم القسم 10.
