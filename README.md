# OMIS — тестовое задание (Backend KPI)

Техническое задание лежит в файле `ТЗ`.

## Что внутри

- `backend/` — NestJS API + Prisma (MySQL)

## Быстрый старт (проверка)

```bash
cd backend
npm install
cp .env.example .env
```

Отредактируйте `backend/.env` под свою БД (как минимум `DATABASE_URL`, `JWT_SECRET`).

### Что такое JWT_SECRET

- `JWT_SECRET` — секрет сервера для **подписи/проверки** JWT.
- Для локальной проверки можно поставить любую строку, например `JWT_SECRET="dev-secret"` (или сгенерировать `openssl rand -hex 32`).

Далее:

```bash
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

## Ручная проверка API (curl) — примеры запросов

## Откуда берётся KPI (важно)

**KPI не вводится пользователем и не хранится отдельным полем.** Он **считается на сервере** при запросе `GET /my-performance`.

Кто что вводит:
- **ADMIN** задаёт “план” в `Metric` (`targetValue`, `weight`)
- **ADMIN** заносит “факт” в `Review` (`factValue` за месяц)

Как считается:
\[
KPI = \sum(\min(\frac{factValue}{targetValue}, 1.0) \times weight) \times 100\%
\]

Важные правила из ТЗ:
- **cap 100%** по каждой метрике: если факт больше плана, \(\min(...,1.0)\)
- **сумма весов** метрик на одного пользователя **в рамках месяца** не должна превышать **1.0**

## Как “назначаются” метрики пользователю в этой реализации

В этой реализации “назначение метрики” происходит в момент `POST /reviews` (ADMIN выставляет факт пользователю за месяц по конкретной метрике).

Ниже — команды, которые можно копировать в терминал и проверять API руками.

### Как понимать результаты

- В “основном сценарии” запросы должны проходить успешно (обычно **201/200**).
- В блоке “проверки ошибок” запросы **специально** должны возвращать **4xx** (это значит, что Guards/валидации работают).

Перед началом убедись, что API уже запущен (см. “Быстрый старт”, команда `npm run start:dev`).

Дальше (во втором терминале, все команды выполняй в нём же):

```bash
API_URL="http://localhost:3000" # должен совпадать с PORT в backend/.env
TS=$(date +%s)
ADMIN_EMAIL="admin_${TS}@test.com"
USER_EMAIL="user_${TS}@test.com"
```

Важно:
- выполняй этот блок и все `curl` ниже **в одном и том же терминале**, чтобы переменные (`$API_URL`, `$ADMIN_EMAIL` и т.д.) сохранились
- если хочешь свои данные — просто замени значения `ADMIN_EMAIL/USER_EMAIL` и пароли в `curl -d ...`

## Основной сценарий (happy path) — выполняй по порядку

Ниже один “каноничный” сценарий, который показывает:
- JWT авторизацию
- роли (ADMIN/USER)
- создание метрик (план)
- выставление факта за месяц
- расчёт KPI (включая cap до 100% и сумму весов)

Ожидаемый KPI в примере ниже: **88%**.

### 1) Регистрация ADMIN

```bash
curl -s -X POST "$API_URL/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"Password123!\",\"role\":\"ADMIN\"}"
```

Ожидаемо: JSON с `id`, `email`, `role`.
Если вместо этого ты получаешь 409 — значит такой email уже существует (поменяй `ADMIN_EMAIL` или заново выполни блок с `TS`).

### 2) Логин ADMIN → получить JWT

```bash
ADMIN_TOKEN=$(curl -s -X POST "$API_URL/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"Password123!\"}" \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).access_token")
echo "$ADMIN_TOKEN"
```

Ожидаемо: строка JWT (длинная строка вида `eyJ...`).

### 3) Создать 2 метрики (ADMIN), веса суммарно = 1.0

```bash
METRIC1_ID=$(curl -s -X POST "$API_URL/metrics" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Coding Tasks","targetValue":10,"weight":0.6}' \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).id")
echo "$METRIC1_ID"

METRIC2_ID=$(curl -s -X POST "$API_URL/metrics" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Help Desk","targetValue":100,"weight":0.4}' \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).id")
echo "$METRIC2_ID"
```

Ожидаемо: 2 UUID метрик.

### 4) Регистрация USER

```bash
USER_ID=$(curl -s -X POST "$API_URL/auth/register" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$USER_EMAIL\",\"password\":\"UserPass123!\",\"role\":\"USER\"}" \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).id")
echo "$USER_ID"
```

Ожидаемо: UUID пользователя.
Если получаешь 409 — email уже существует (поменяй `USER_EMAIL`).

### 5) Выставить факт (reviews) за месяц (ADMIN)

```bash
PERIOD="$(date -u +%Y-%m-15T12:00:00.000Z)"
curl -s -X POST "$API_URL/reviews" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"userId\":\"$USER_ID\",\"metricId\":\"$METRIC1_ID\",\"factValue\":8,\"period\":\"$PERIOD\"}"

curl -s -X POST "$API_URL/reviews" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"userId\":\"$USER_ID\",\"metricId\":\"$METRIC2_ID\",\"factValue\":120,\"period\":\"$PERIOD\"}"
```

Ожидаемо: JSON review. `period` в ответе будет нормализован до первого дня месяца (UTC).
Если получаешь 404 `User not found` — пользователь был soft-delete (или неверный `USER_ID`).
Если получаешь 400 по весам — ты превысил суммарный `weight` за месяц (см. правило <= 1.0).

### 6) Логин USER → получить JWT

```bash
USER_TOKEN=$(curl -s -X POST "$API_URL/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$USER_EMAIL\",\"password\":\"UserPass123!\"}" \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).access_token")
echo "$USER_TOKEN"
```

### Мой KPI (USER)

```bash
curl -s "$API_URL/my-performance" \
  -H "Authorization: Bearer $USER_TOKEN"
```

Ожидаемо: `performanceByMonth` не пустой, KPI = **88%**.

## Дополнительно: рандомные данные (на следующий месяц)

```bash
# План (ADMIN): 5 метрик, каждая weight=0.2
METRICS=()
for i in 1 2 3 4 5; do
  TARGET=$((RANDOM % 90 + 10)) # 10..99
  ID=$(curl -s -X POST "$API_URL/metrics" \
    -H "Authorization: Bearer $ADMIN_TOKEN" \
    -H 'Content-Type: application/json' \
    -d "{\"name\":\"Random Metric $i\",\"targetValue\":$TARGET,\"weight\":0.2}" \
    | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).id")
  METRICS+=("$ID:$TARGET")
done
printf '%s\n' "${METRICS[@]}"

# Факт (ADMIN): для каждой метрики случайный factValue (0..2*target)
# Используем следующий месяц, чтобы не конфликтовать с весами основного сценария.
P_RANDOM="$(date -u -d '+1 month' +%Y-%m-15T12:00:00.000Z)"
for item in "${METRICS[@]}"; do
  ID="${item%%:*}"
  TARGET="${item##*:}"
  FACT=$((RANDOM % (TARGET * 2 + 1)))
  curl -s -X POST "$API_URL/reviews" \
    -H "Authorization: Bearer $ADMIN_TOKEN" \
    -H 'Content-Type: application/json' \
    -d "{\"userId\":\"$USER_ID\",\"metricId\":\"$ID\",\"factValue\":$FACT,\"period\":\"$P_RANDOM\"}"
done
```

Ожидаемо: запросы `POST /reviews` проходят.

### Полезные проверки ошибок (валидации/роли)

Эти запросы **должны** возвращать 4xx.

Без токена (ожидаемо 401):

```bash
curl -i "$API_URL/metrics"
```

USER пытается создать метрику (ожидаемо 403):

```bash
curl -i -X POST "$API_URL/metrics" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Should Fail","targetValue":1,"weight":0.5}'
```

Если этот запрос вернуть **401**, значит токен пользователя невалиден (например, пользователь был soft-delete) — тогда зарегистрируй нового USER и залогинься заново.

Важно: если вернулся **403**, это не “провал” — это **успешная проверка ролей** (USER не может создавать метрики).

Неверный UUID в `users/:id` (ожидаемо 400):

```bash
curl -i -X DELETE "$API_URL/users/not-a-uuid" \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

### Мягкое удаление пользователя (ADMIN) — выполняй в самом конце

```bash
curl -s -X DELETE "$API_URL/users/$USER_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

После soft-delete (`deletedAt` проставлен):
- пользователь больше не может логиниться (**401**)
- по нему нельзя выставлять факт (`POST /reviews`) — будет **404 User not found**

## Эндпоинты (кратко)

- `POST /auth/register`, `POST /auth/login`
- `POST/GET/PUT/DELETE /metrics` (изменения — только `ADMIN`)
- `POST /reviews` (только `ADMIN`)
- `GET /my-performance` (USER и ADMIN)
- `DELETE /users/:id` (мягкое удаление, только `ADMIN`)

Опционально (если прогнать тесты): из `backend/` выполнить `npm run test:e2e`.

