# Справочники и варианты получения, v1

Статус: реализованы хранение, RMQ и административные HTTP-адаптеры. Формы управления,
покупательский gateway и оформление Order ещё подключаются. Этот документ не объявляет
готовым весь процесс исполнения.

## Владельцы и связи

- `delivery_method`: два поддерживаемых алгоритма `pickup` и `shipping`. Администратор меняет
  подпись и доступность, но не создаёт новый алгоритм добавлением строки.
- `carrier`: общий справочник перевозчиков. `code` стабилен и уникален, `name` и `enabled` меняются.
- `carrier_pickup_point`: вручную заведённый ПВЗ перевозчика. Его `code` уникален внутри перевозчика;
  одинаковые коды у разных перевозчиков допустимы. Смена перевозчика существующего ПВЗ запрещена.
- `shop_delivery_option`: настройка способа получения конкретного магазина, уникальная по
  `(shop_uuid, method_code)`. Собственные подпись, порядок и доступность магазина.
- `shop_carrier`: разрешённый для назначения перевозчик магазина, уникальный по паре UUID.
  Покупатель не выбирает перевозчика при оформлении.
- `pickup_point`: настройка точки самовывоза, связанная с UUID адреса Shop и магазина составным FK.
  Фактический адрес редактируется только в Shop; отдельной копии для редактирования нет.
- `shop_projection` / `shop_address_projection`: минимальные локальные проекции, исходные UUID
  сохраняются. Межбазовых FK и запросов к чужим таблицам нет.

Отключение применяется к новым вариантам и назначениям. Оно не означает отмены уже принятых
обязательств. Фиксация условий и состояния конкретного исполнения — отдельный контракт Order/Fulfillment.

## Команды и чтение RMQ

| Команда                                 | Вход сверх курсора / общей команды                                          | Результат                                                 |
| --------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------- |
| `fulfillment.deliveryMethod.list`       | `{}`                                                                        | конечный массив способов                                  |
| `fulfillment.deliveryMethod.update`     | `code`, `expectedVersion`, `name`, `enabled`                                | способ                                                    |
| `fulfillment.carrier.list`              | `limit`, `nextToken?`                                                       | страница перевозчиков                                     |
| `fulfillment.carrier.get`               | `uuid`                                                                      | перевозчик                                                |
| `fulfillment.carrier.create`            | `code`, `name`, `enabled`                                                   | перевозчик                                                |
| `fulfillment.carrier.update`            | `uuid`, `expectedVersion`, `name`, `enabled`                                | перевозчик                                                |
| `fulfillment.carrierPickupPoint.list`   | `carrierUuid`                                                               | страница ПВЗ                                              |
| `fulfillment.carrierPickupPoint.get`    | `carrierUuid`, `uuid`                                                       | ПВЗ                                                       |
| `fulfillment.carrierPickupPoint.create` | `carrierUuid`, `code`, `name`, `address`, `instructions?`, `enabled`        | ПВЗ                                                       |
| `fulfillment.carrierPickupPoint.update` | поля создания, `uuid`, `expectedVersion`                                    | ПВЗ                                                       |
| `fulfillment.shop.options`              | `shopUuid`                                                                  | конечный массив настроек способов                         |
| `fulfillment.shop.setOption`            | `shopUuid`, `methodCode`, `expectedVersion`, `name`, `enabled`, `sortOrder` | настройка                                                 |
| `fulfillment.shop.carriers`             | `shopUuid`                                                                  | страница назначений                                       |
| `fulfillment.shop.setCarrier`           | `shopUuid`, `carrierUuid`, `expectedVersion`, `enabled`                     | назначение                                                |
| `fulfillment.shop.addresses`            | `shopUuid`                                                                  | страница проекций адресов самовывоза, включая исключённые |
| `fulfillment.pickupPoint.list`          | `shopUuid`                                                                  | страница точек, включая отключённые                       |
| `fulfillment.pickupPoint.get`           | `shopUuid`, `uuid`                                                          | точка                                                     |
| `fulfillment.pickupPoint.create`        | `shopUuid`, `addressUuid`, `name`, `instructions?`, `enabled`               | точка                                                     |
| `fulfillment.pickupPoint.update`        | поля создания, `uuid`, `expectedVersion`                                    | точка                                                     |

Каждая изменяющая команда содержит стабильный `commandId` (UUID) и проверенный `actorUuid`.
UUID команд и контекста нормализуются на входе сервиса к нижнему регистру, как в Store;
другой регистр того же commandId не создаёт отдельную блокировку или повторный эффект.
Они не требуются чтению. `expectedVersion` и `version` — десятичные строки; перевод через
JS number запрещён. Для первого `setOption` / `setCarrier` используется `expectedVersion: "0"`;
для изменения — текущая положительная версия. Версия точки не является версией адреса Shop.

Коллекции с произвольным размером: `{ items, meta: { limit, nextToken } }`, limit 1–100;
дальнейшее чтение — только по nextToken, конец — null. Нет totalRows и offset.
Массивы способов ограничены двумя поддерживаемыми алгоритмами и не имеют курсора.

Эффект команды, квитанция повтора и outbox записываются одной транзакцией. Изменённое содержимое
с прежним commandId даёт 409. Порядок JSON-полей не влияет на распознавание повтора; порядок
элементов массивов сохраняет значение. Конкурентное изменение прежней версии даёт 409.
Неизвестный объект чтения — 404; чужой магазин/перевозчик в scoped чтении также даёт 404.

## Чтение для оформления

- `fulfillment.receivingOptions.get { shopUuid }`: массив `{ uuid, version, methodCode, name, costType: 'free' }`.
- `fulfillment.pickupPoint.available { shopUuid, limit, nextToken? }`: только доступные точки с
  `{ uuid, version, name, address, addressVersion, instructions }`. `addressVersion` — версия источника Shop.
- `fulfillment.carrierPickupPoint.available { carrierUuid, limit, nextToken? }`: доступные ПВЗ
  назначенного перевозчика. Авторизованную привязку перевозчика к конкретному исполнению
  должен проверить владелец заказа/исполнения перед открытием покупательского маршрута.

Самовывоз появляется при включённых глобальном способе, настройке магазина и хотя бы одной
точке с действующим pickup-адресом Shop. Отправка появляется при включённых способе/настройке,
разрешённом активном перевозчике магазина и хотя бы одном его активном ПВЗ.
Не готовая проекция магазина в покупательском запросе — 503, а не ложный пустой справочник.
Эти чтения не заменяют серверную проверку и фиксацию выбора при оформлении.

## Shop: события и восстановление

Источник публикует `shop.created` / `shop.updated`, producer=`shop_srv`, aggregateType=`shop`,
**aggregateId**=`Shop.uuid`, aggregateVersion=`Shop.version`, schemaVersion=3, полный payload Shop.
Fulfillment принимает только минимальный проверенный снимок UUID, версии, имени и адресов;
юридические реквизиты и контакты не сохраняются в inbox/проекции.

Последовательные версии применяются атомарно. Повторы/устаревшие версии не откатывают проекцию.
Разрыв паркуется, затем запрашивается авторитетный снимок `shop.getByUuid`. При старте выполняется
курсорный bootstrap через `shop.getAll`. Чужой UUID в восстановленном ответе отклоняется.
ACK события отправляется после долговечной записи, включая parking; доступность Shop
не влияет на ACK уже сохранённого события. Восстановлением управляет один фоновый worker.
Ошибка отдельного магазина не прерывает batch; last_attempt_at сохраняется перед RPC,
ещё не обработанные магазины получают приоритет перед повторными попытками. Ошибки
bootstrap не блокируют известные issues, невалидный Shop не прерывает остальную страницу.
Для ошибки до записи предусмотрен повтор с задержкой 1 секунда и prefetch=1;
невалидное сообщение отправляется в отдельную dead-letter очередь.
UUID события, магазина и адресов приводятся к нижнему регистру до сравнения,
проверки уникальности и блокировок. Внутренний журнал recovery содержит фазу,
безопасный UUID и вид отказа, но не полный payload или credentials.

Shop сохраняет UUID при редактировании/перестановке адресов. Отсутствующие в очередном снимке
адреса остаются в Fulfillment с `present=false`, обеспечивая FK прежних точек. Такая точка больше
не предлагается новым заказам, но её можно отключить в админке. Повторяющиеся UUID адресов
в одном снимке или попытка перенести UUID к другому магазину отклоняются целиком.

## Административный HTTP

Admin Gateway, существующая административная сессия, префикс `/v1/fulfillment`:

- `GET /methods`, `PATCH /methods/:methodCode`.
- `GET|POST /carriers`, `GET|PATCH /carriers/:uuid`.
- `GET|POST /carriers/:carrierUuid/pickup-points`, `GET|PATCH .../:uuid`.
- `GET /shops/:shopUuid/options`, `PUT .../options/:methodCode`.
- `GET /shops/:shopUuid/carriers`, `PUT .../carriers/:carrierUuid`.
- `GET /shops/:shopUuid/addresses`.
- `GET|POST /shops/:shopUuid/pickup-points`, `GET|PATCH .../:uuid`.

HTTP body передаёт поля изменения и commandId. UUID контекста берутся из маршрута, actorUuid —
из проверенной сессии; присланный клиентом автор не используется. Ответы проверяются по явным
Entity с whitelist, помечаются `Cache-Control: no-store`. Сам Fulfillment публичного HTTP CRUD
не открывает; внутренний HTTP используется для `/health`.

События `fulfillment.<aggregate_type>.updated.v1` и `fulfillment.delivery_method.updated.v1`
являются внутренними, записываются через общий outbox. Это не будущий контракт перевозчика.
Карточки товаров и их состав справочниками не запрашиваются и не передаются.

## Проверки

- Unit и сборка сервиса, интеграция PostgreSQL на случайной схеме: повтор/конкуренция, FK,
  cursor, проекции и recovery, изоляция магазинов, доступность и выключение настроек.
- В Admin Gateway: `yarn test --runInBand fulfillment.http.spec.ts` — HTTP/session/DTO boundary.
- Из Sellgar workspace: `node agent/scripts/smoke-shop-address-identity.cjs` — настоящие HTTP,
  RMQ, outbox и PostgreSQL, отдельные случайные схемы, очереди и exchange. Сборки Shop,
  Fulfillment и Admin Gateway должны быть актуальны. По умолчанию credentials читаются
  из локального Cart env, альтернативный путь задаёт `SHOP_TEST_ENV_FILE`; значения не выводятся.
  Auth harness изолирован от рабочего Identity, отдельные HTTP-тесты проверяют существующий guard.

## Административное управление получением магазина

- `fulfillment.shop.carrierSettings { shopUuid, limit, nextToken? }` возвращает страницу
  `{ carrier, setting }`: все глобальные перевозчики, включая отключённых, с настройкой
  только указанного магазина; `setting: null` означает отсутствие связи. Курсор привязан к магазину.
- `fulfillment.shop.carrierSetting { shopUuid, carrierUuid }` возвращает ту же модель для
  формы создания/изменения настройки. Неизвестный перевозчик — 404; неготовая проекция магазина — 503.
- Прежний `fulfillment.shop.carriers` сохраняет семантику страницы уже существующих назначений.
  Команда `setCarrier` и её ответ не меняются; первая настройка использует `expectedVersion: "0"`.
- `pickupPoint.list/get` включают связанную `address`: минимальную проекцию адреса Shop,
  включая `present`, `type` и `sourceVersion`. Исключённый адрес не исчезает из карточки
  существующей точки; для него сохраняется последняя версия фактически полученных данных.
  Создание/изменение точки по-прежнему возвращает прежнюю командную сущность без обязательной relation.
- Admin HTTP: `GET /v1/fulfillment/shops/:shopUuid/carrier-settings`,
  `GET .../carrier-settings/:carrierUuid`. Чтения под существующей Admin-сессией, `no-store`.
  Gateway и frontend явно валидируют вложенные read models; дополнительных HTTP/RMQ запросов
  на каждую строку страницы не требуется.
- Порядок доставки: сервис и gateway с расширенными чтениями, затем frontend-потребитель.
  Схема БД и события не меняются.
