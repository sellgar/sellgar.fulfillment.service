# Dev-доставка Fulfillment

Контракт задачи от 2026-12-19: исправить замечания аудита и доставить текущий catalog
foundation в dev для ручной проверки. Полный процесс исполнения Order/Store и экран
справочников ещё не реализованы. Тестовые заказы для этого rollout очищать не требуется.

Используется существующий общий CI `delivery-v0.7.0`:
unit → build → publish → migrate → deploy. Development push публикует проверенные
application/migration images и доставляет `fulfillment-service` в `sellgar-dev`.
Приложением управляет Helm CI; отдельные runner и Argo Application не создаются.

## Runtime и конфигурация

- Корневой Dockerfile имеет targets `tests`, `application`, `migration`, Node 24
  закреплён существующим digest. Yarn install — immutable.
- Runtime работает от UID 1000 с production dependencies, read-only filesystem,
  без capabilities; /tmp — ограниченный emptyDir. Миграции выполняет отдельный image
  до приложения, synchronize/migrationsRun отключены.
- Внутренний HTTP/Service 8080, `/health` проверяет PostgreSQL и оба RMQ consumer;
  публичного Ingress нет.
- База/login `fulfillment_srv`, Secret `fulfillment-database`.
  Отдельный Secret `fulfillment-pagination` содержит `token-secret`.
  Существующие `rabbitmq-default-user` и `ghcr-pull` переиспользуются.
- Очереди `fulfillment_srv.command.queue`, `fulfillment_srv.event.queue`,
  Shop source `shop_srv.command.queue`, exchange `event.exchange`.
- Helm values и не содержащий секретов env принадлежат этому репозиторию.
  Secret values, kubeconfig и DB dumps в Git не включаются.
- Prod values остаются незаполненными. Ручной production workflow не означает
  авторизацию или готовность production-среды.

## Проверки

Из корня сервиса:

```bash
docker build --target tests .
docker build --target application -t sellgar-fulfillment-deploy:application .
docker build --target migration -t sellgar-fulfillment-deploy:migration .
```

Из корня workspace:

```bash
node agent/scripts/smoke-checkout-images.cjs fulfillment
node agent/scripts/smoke-shop-address-identity.cjs
```

Первый smoke использует только временную приватную Docker-сеть и новые контейнеры:
миграции дважды от non-superuser, production dependencies, non-root/read-only запуск,
readiness 200 → 503 после отключения брокера. Второй проверяет реальные HTTP/RMQ/outbox
и Shop identity на собственных схемах и очередях. Рабочие volumes не подключаются.

До первого push необходимо подготовить DB Secrets/роль/Database и доступ репозитория
к общему online runner. Порядок и фактические результаты rollout находятся в
workspace infrastructure `docs/fulfillment-service.md`.
