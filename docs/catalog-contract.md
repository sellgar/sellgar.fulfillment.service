# Способы получения, ПВЗ и настройки магазинов

Актуальный контракт после уточнения пользователя 2026-12-20. Сохранение выбора в заказ и исполнение Order/Store — отдельный этап.

## Владение

Fulfillment владеет системным справочником delivery_method, общим редактируемым pickup_point и подключениями магазина. Shop владеет магазином; Fulfillment хранит минимальную проекцию его UUID/названия. ПВЗ имеет собственный адрес и не зависит от Shop addresses или перевозчика.

Справочник delivery_method содержит только `pickup` («Самовывоз») и `courier` («Курьерская доставка»). Запись состоит из кода и названия; глобальных флагов, версий и пользовательского CRUD нет. Код определяет поведение, переименование строки не меняет его. Расширение системного набора требует изменения контракта и миграции.

Магазин включает способы через shop_delivery_option. ПВЗ подключается независимо через shop_pickup_point и может использоваться несколькими магазинами. Связи сохраняют UUID, версии и отдельный enabled. ПВЗ используются только для самовывоза; курьеру нужен адрес, вводимый покупателем. Отсутствие ПВЗ не делает курьерскую доставку недоступной.

## Команды и чтения

- pickupPoint.list/get/create/update: общий справочник name/address/instructions, без shop/carrier/address UUID.
- shop.methodSettings/methodSetting: системные способы с nullable настройкой магазина.
- shop.pickupPointSettings/pickupPointSetting: общие ПВЗ с nullable настройкой магазина.
- shop.saveSettings: один commandId, methods [{methodCode,expectedVersion,enabled}] (до двух уникальных кодов), pickupPoints [{pickupPointUuid,expectedVersion,enabled}] (до 1000). Массивы — изменения, отсутствующие связи не меняются. Одна транзакция, shop lock, проверка версий, outbox, receipt. Любая ошибка откатывает весь пакет.
- shop.setOption/setPickupPoint: те же инварианты для точечной команды; форма Admin использует только пакетное сохранение.
- receivingOptions.get: включённые магазином системные способы. У курьера нет зависимости от наличия ПВЗ.
- pickupPoint.available: подключённые ПВЗ, только если у магазина включён pickup.
- shop.summaries: пакетная сводка подключений; не определяет доступность checkout.

Внутренние команды имеют префикс `fulfillment.`. Прежних deliveryMethod.list/get/create/update handlers нет. Метод нельзя создать или изменить ни через Admin HTTP, ни через RMQ.

Списки сохраняют shared cursor contract limit 1..100/nextToken. UUID из Shop сохраняются, FK только локальные. Отсутствующая проекция — 503; готовый магазин без подключений возвращает пустые списки.

Первая связь имеет expectedVersion «0», обновление — текущую положительную строковую версию. Bigint не преобразуется в number. Идемпотентность и события связей/ПВЗ остаются прежними. Новых событий изменения системного справочника нет.

## HTTP

Admin session и no-store, префикс `/v1/fulfillment`:

- GET|POST `/pickup-points`, GET|PATCH `/pickup-points/:uuid`.
- PUT `/shops/:shopUuid/settings`.
- GET `/shops/:shopUuid/method-settings[/:methodCode]`.
- PUT `/shops/:shopUuid/options/:methodCode`.
- GET `/shops/:shopUuid/pickup-point-settings[/:uuid]`.
- PUT `/shops/:shopUuid/pickup-points/:uuid`.
- GET `/shop-summaries?shopUuids=...`.

`/methods`, carrier routes и мутации Shop addresses отсутствуют. Actor определяется сессией, shop/point/code — проверенным path. Для методов разрешены только pickup/courier.

Client Gateway предоставляет session GET `/v1/fulfillment/receiving-methods` и `/pickup-points`. Shop берётся из конфигурации storefront. Ответы содержат только display-поля; внутренние версии и связи исключены. При оформлении до выбора способа зависимое поле скрыто; pickup показывает подключённые ПВЗ, courier — адрес доставки. Выбор сейчас локален: сохранение в Order пользователь отложил.

## Миграция

SystemReceivingMethods1797780000000 сохраняет самовывоз и его подключения; глобально отключённый прежде pickup не становится доступным автоматически. Старые shipping и произвольные записи удаляются с их связями магазинов. Courier добавляется без подключений; менеджер включает его отдельно. ПВЗ, адреса, UUID, версии и shop_pickup_point не меняются. После перехода DB CHECK запрещает другие коды.

Исторические миграции не переписываются. Автоматического down нет: удалённые произвольные записи нельзя достоверно восстановить. История receipts/outbox сохраняется. Нужна согласованная доставка Fulfillment и consumers; до этого обновлённая витрина несовместима со старым shipping в ответе.

Проверки: unit/build, изолированные PostgreSQL integration (чистая и заполненная старая схема), Admin/Client HTTP boundary, frontend controller/domain tests, workspace smoke-shop-address-identity.cjs (реальные HTTP/RMQ/SQL, отдельные схемы/очереди и cleanup).

- Доступность ПВЗ определяется только подключением к магазину при включённом самовывозе. Глобального enabled у записи справочника нет: он удалён из модели, команд и интерфейса. Закрытие ПВЗ требует отдельного процесса и этим флагом не моделируется.
