# خط أنابيب استخراج وإثراء بيانات أصحاب القرار

خدمة Python مستقلة داخل مجلد `pipeline/`. تعمل بجانب تطبيق Cloudflare الحالي ولا تغيّره. تنفذ المراحل الأربع وتصدّر ملف CSV للعملاء المؤهلين فقط.

## المراحل

1. **إشارات النية الحية:** بحث Serper بآخر 7 أيام (`tbs=qdr:w`) + إعلانات التوظيف الحديثة عبر `python-jobspy` (Indeed وGlassdoor وLinkedIn). إزالة التكرار واستبعاد مواقع الأخبار والأدلة.
2. **صاحب القرار:** بحث X-Ray على LinkedIn عبر Serper، ثم Gemini يستخرج الاسم والمسمى ورابط الحساب من النتائج فقط. لا يخترع أسماء.
3. **البريد المؤكد:** توليد الصيغ `first@` و`first.last@` و`f.last@` و`firstlast@` و`firstl@`. فحص MX عبر `dnspython` أو DNS-over-HTTPS. ثم فحص Reacher عبر HTTP. التصدير فقط عندما تكون النتيجة `safe` وليست Catch-All.
4. **التأهيل والتخصيص:** سحب الصفحة الرئيسية وصفحة "About" عبر Crawl4AI (أو جلب HTML بسيط عند فشله)، ثم Gemini يعطي درجة 1-10 وسبب استبعاد وجملة افتتاحية. التصدير فقط للدرجة أعلى من 7 مع جملة افتتاحية موجودة.

## المتطلبات

- Python 3.10 أو أحدث.
- مفاتيح: `SERPER_API_KEY` و`GEMINI_API_KEY`.
- خدمة Reacher من المشروع مفتوح المصدر [reacherhq/check-if-email-exists](https://github.com/reacherhq/check-if-email-exists). تعمل محليًا عبر Docker.
- `REACHER_API_URL` الافتراضي: `http://localhost:8080/v0/check_email`. يمكن كتابة عنوان الخدمة الأساسي فقط مثل `http://localhost:8080` وسيُضاف المسار تلقائيًا. داخل Docker Compose استعمل `http://reacher:8080/v0/check_email`.
- `REACHER_API_KEY` اختياري. إذا ضبطت `RCH__HEADER_SECRET` في خادم Reacher فضع نفس القيمة هنا؛ تُرسل في ترويسة `x-reacher-secret`. للخدمة المستضافة `https://api.reacher.email/v0/check_email` تُرسل في ترويسة `Authorization`.

ضع المفاتيح في **Settings → Project settings → Secrets** في Freebuff. لا تضعها في ملف داخل المستودع ولا في رسالة.

انسخ بقية الإعدادات من `pipeline/.env.example` عند الحاجة.

## التشغيل المحلي

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r pipeline/requirements.txt
python -m playwright install --with-deps chromium   # متصفح Crawl4AI

export SERPER_API_KEY="..."
export GEMINI_API_KEY="..."
export REACHER_API_URL="http://localhost:8080/v0/check_email"

# شغّل Reacher محليًا من صورة Docker الرسمية
# docker run --rm -p 127.0.0.1:8080:8080 reacherhq/backend:latest

python -m pipeline run --max-companies 10 --threshold 7
```

الناتج:

- `pipeline/out/leads_<UTC>.csv`: الأعمدة المطلوبة بالترتيب:
  `company_name, website, first_name, last_name, job_title, verified_email, intent_signal, qualification_score, icebreaker`
- `pipeline/out/leads_<UTC>.summary.json`: الإحصاءات وسبب استبعاد كل شركة.

خيارات مفيدة:

```bash
python -m pipeline run --queries 'query1;query2' --roles 'head of marketing;vp of sales'
python -m pipeline run --no-jobspy        # بدون سحب إعلانات التوظيف
python -m pipeline run --no-crawl4ai      # جلب HTML بسيط بدل المتصفح
python -m pipeline run --industry "Fintech" --location "United Kingdom"
```

## التشغيل عبر Docker

من جذر المستودع، أمر واحد يشغّل Reacher وخط الأنابيب معًا (ملف `docker-compose.yml`):

```bash
export SERPER_API_KEY="..."
export GEMINI_API_KEY="..."
# اختياري: export REACHER_API_KEY="نفس قيمة RCH__HEADER_SECRET"

docker compose run --rm pipeline run --max-companies 10
```

سيبدأ Compose خدمة `reacher` تلقائيًا على `http://reacher:8080` ويضبط `REACHER_API_URL=http://reacher:8080/v0/check_email`. يحتاج خادم Reacher إلى منفذ TCP 25 صادر مفتوح لفحص SMTP.

بدون Compose:

```bash
docker run -d --name reacher -p 127.0.0.1:8080:8080 reacherhq/backend:latest

docker build -f pipeline/Dockerfile -t scaleflow-lead-pipeline .
docker run --rm \
  -e SERPER_API_KEY -e GEMINI_API_KEY \
  -e REACHER_API_URL=http://host.docker.internal:8080/v0/check_email \
  -e REACHER_API_KEY \
  -v "$PWD/pipeline/out:/app/pipeline/out" \
  scaleflow-lead-pipeline run --max-companies 10
```

صورة Docker تثبت `python-jobspy` و`crawl4ai` ومتصفح Chromium. لم أبنِ الصورة هنا لأن Docker غير متوفر في بيئة التنفيذ هذه.

## خدمة Reacher

المصدر: [reacherhq/check-if-email-exists](https://github.com/reacherhq/check-if-email-exists).

تشغيل الخدمة محليًا:

```bash
docker run --rm -p 127.0.0.1:8080:8080 reacherhq/backend:latest
```

نقطة النهاية هي `POST /v0/check_email` (أو `/v1/check_email` في الإصدارات الأحدث). يرسل الخط `POST` إلى `REACHER_API_URL` بالجسم `{"to_email": "name@domain.com"}`. لا تستعمل رابط GitHub نفسه في `REACHER_API_URL`. إذا وضعت عنوانًا أساسيًا مثل `http://localhost:8080` يضيف الخط `/v0/check_email` تلقائيًا.

- خدمة محلية أو `reacherhq/backend`: إذا وُجد `REACHER_API_KEY` يُرسل في ترويسة `x-reacher-secret`. يجب أن تطابق قيمة `RCH__HEADER_SECRET` في الخادم (إن ضُبطت).
- الخدمة المستضافة `https://api.reacher.email/v0/check_email`: يُرسل `REACHER_API_KEY` في ترويسة `Authorization`.

الاستجابة المتوقعة تحتوي على:

```json
{
  "is_reachable": "safe",
  "smtp": {"is_catch_all": false, "is_deliverable": true},
  "mx": {"accepts_mail": true}
}
```

قواعد التصدير الصارمة:

- `is_reachable` يجب أن تكون `safe`.
- `smtp.is_catch_all` يجب ألا تكون `true`؛ نطاقات Catch-All تُستبعد كليًا.
- `invalid` و`risky` و`unknown` وأي خطأ في الخدمة لا تُصدَّر.
- إن لم يوجد سجل MX لا يُستدعى Reacher أصلًا.

## قواعد التشغيل

- تأخير عشوائي بين طلبات Serper (`REQUEST_MIN_DELAY` و`REQUEST_MAX_DELAY`) مع إعادة المحاولة عند 429 و5xx.
- يدعم `HTTPS_PROXY` و`HTTP_PROXY` عبر متغيرات البيئة القياسية.
- الملف النهائي للتصدير إلى أداة إرسال مثل Instantly أو Smartlead على نطاق ثانوي مسخّن. لا تستخدم Gmail مجاني.
- الحد المقترح 30 رسالة يوميًا لكل حساب بريد.
- سحب LinkedIn وIndeed وGlassdoor قد يُحجب أو يخالف شروط المنصات. استخدم `--no-jobspy` أو مصادر رسمية إذا لزم.
- الجملة الافتتاحية مبنية على نص الموقع وإشارة النية فقط. لا تُصدَّر شركة إذا لم يوجد نص موقع أو جملة افتتاحية.

## الاختبارات

```bash
python3 -m unittest discover -s pipeline/tests -v
```

الاختبارات تحاكي Serper وGemini وReacher وDNS والمواقع. لا تحتاج مفاتيح ولا شبكة. عدد الاختبارات: 20.
