# Проверка первичной анкеты на физическом Android

## Перед запуском

Это план отдельной синтетической проверки, не запуск production. Нужны ноутбук и Android в одной доверенной Wi-Fi сети. Условия: изолированная local PostgreSQL phychology_flow_test / flow_test_app на loopback:5432, свободное эксклюзивное окно после backend/reviewer. Не использовать ordinary dev/prod или реальные данные. Тестовый frontend: HTTPS на конкретном LAN IP (на момент проверки 192.168.100.18) и свободном порту5199; Express только 127.0.0.1:3598; Vite preview только готовый dist, proxy /api → loopback. Не использовать dev server/HMR/@fs: это могло бы открыть исходники на LAN. Не открывать PostgreSQL/Express наружу. Exact APP_ORIGIN = https://192.168.100.18:5199, без slash, не подменять проверку Origin. Сначала проверить IP/свободные порты:

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object InterfaceAlias,IPAddress
Get-NetTCPConnection -State Listen -LocalPort 5199,3598 -ErrorAction SilentlyContinue
```

Если IP изменился, использовать новый **точный** IP в сертификате, APP_ORIGIN, Vite и ссылке. Если есть listener, выбрать другой свободный порт, не завершать процессы пользователя. Если Wi-Fi изолирует клиентов или firewall блокирует LAN, тест остановить, не изменять сетевые политики без отдельного согласия.

## Временный HTTPS сертификат

Git OpenSSL уже установлен; mkcert/ADB в PATH не найдены. Не нужен публичный туннель, не менять системное доверие. Временный сертификат с IP SAN создаётся в отдельной папке TEMP вне Git; ключ остаётся на ноутбуке. Самоподписанный сертификат НЕ гарантирует доступ Android Chrome: пока браузер не доверяет ему, остановиться и согласовать доверенный временный сертификат на тестовом устройстве либо проверить отдельный USB loopback workflow (ADB сейчас не установлен; установка/USB debugging отдельно согласуются). Не советуем обходить предупреждения Chrome, не устанавливаем CA/ключ в глобальные trust stores автоматически. Даже после отдельного решения о доверии — только синтетические аккаунты, временный материал удалить после теста. Предложенный точный сценарий создания сертификата (выполнять лишь в согласованное окно):

```powershell
$ip = '192.168.100.18' # заменить на проверенный фактический IPv4
$httpsPort = 5199
$apiPort = 3598
$origin = "https://${ip}:${httpsPort}"
$certDir = Join-Path $env:TEMP ("golden-orbit-phone-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $certDir | Out-Null
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
& $openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -keyout "$certDir\key.pem" -out "$certDir\cert.pem" -subj "/CN=$ip" -addext "subjectAltName=IP:$ip"
if ($LASTEXITCODE -ne 0) { throw 'Certificate generation failed' }
& $openssl x509 -in "$certDir\cert.pem" -noout -fingerprint -sha256 -ext subjectAltName
```

Fingerprint проверяется локально, ключ никому не передаётся, не коммитится/не сохраняется в чат. Публичный certificate может быть нужен для отдельно одобренной процедуры доверия, не private key. Не обещаем физическую проверку, если Android не установит безопасное соединение.

## Backend + frontend (после освобождения test DB)

1. Отдельный временный launcher phone-preview.mjs вне репозитория (путь выдаётся оператору текущего теста) подготовлен на основе существующего continuation integration harness. Guard фактического DB connection current_database=phychology_flow_test, current_user=flow_test_app, inet loopback5432; проверяет public table counts, создаёт уникальную namespace phone_<uuid>, назначает search_path только ей в app и audit pools до запросов, применяет свежие migration SQL в отдельной транзакции. API explicit loopback; exact HTTPS APP_ORIGIN, NODE_ENV=test. Стоковый npm run dev применять нельзя: он читает .env и слушает без explicit loopback. Логины/коды не печатать и не передавать в чат; test cookies в существующем NODE_ENV=test не имеют Secure flag, поэтому только вымышленные данные и TLS, не real-client pilot.
2. Дождаться актуального frontend build и эксклюзивного окна DB. Launcher проверяет готовый dist (обычные файлы, без symlinks, скрытых файлов, source map и неожиданных расширений). Используется Vite preview с configFile:false, publicDir:false, explicit build.outDir=dist, HTTPS на фактическом IP:5199 и /api proxy на 127.0.0.1:3598. Никакого Vite dev server, HMR или доступа к workspace. Сам создаёт одноразовый IP-SAN сертификат, проверив отсутствие key/cert paths; в этом варианте не запускать ручную генерацию из предыдущего примера. После root approval:

```powershell
Set-Location 'D:\IT-INCUBATOR\StarTaps\phychology.flow_mono-repo\phychology.flow_back'
node --env-file=.env.test --import tsx '<точный временный путь phone-preview.mjs>' 192.168.100.18 --approved-synthetic-phone-test
```

Проверить локально listen addresses, не останавливать чужие процессы. На телефоне открыть https://192.168.100.18:5199 (или фактический адрес), только если браузер подтвердил сертификат; без этого не вводить credentials. Ctrl+C или автоматический timeout 20 минут закрывает только собственные сервисы, app/audit pools, проверяет owner/name новой schema и удаляет только её, сверяет прежние public counts, удаляет собственные cert/key. При аварии не угадывать namespace и не чистить public: точную namespace сообщает launcher, дальнейшая проверка отдельно.

## Сценарий и завершение

Алина вручную подтверждает доступ с телефона. На синтетической карточке: войти/подключиться, отложить анкету и проверить доступные задания, открыть снова, вводить проценты 0/100 и N/A Q4/5, Q8 три независимых поля, сохранить, перезагрузить и продолжить с позиции, явно отправить, проверить read-only. Психолог в отдельной сессии до submit видит только статус, после submit — ответы. Мобильная клавиатура, прокрутка, ориентация, отсутствие горизонтального overflow; ошибки и восстановление связи не подменяют server ACK. Это физический Android тест только при фактическом ручном подтверждении; headless 320/360/1440 — отдельная эмуляция.

Прекратить только собственный launcher (Ctrl+C либо timeout), rollback/точная очистка synthetic fixtures и сверка прежнего baseline/audit, проверить что свои listeners закрылись; никогда не трогать уже запущенные IDE серверы. Временные cert/key удалить только из проверенной созданной TEMP папки (отдельные точные файлы, без recursive массовой очистки); если добавлялось отдельно одобренное доверие на тестовом Android, снять его вручную. No ordinary migration, no deploy, no public network exposure.

Статус: план, команды ещё не запускались; физический телефон, доверие сертификата и успешная сеть не проверены.
