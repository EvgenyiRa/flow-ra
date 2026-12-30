import { Page, expect, test, BrowserContext, Locator } from '@playwright/test';
import {
  /*startMockPushServer,
  stopMockPushServer,*/
  getReceivedPushes,
  clearReceivedPushes,
  /*ensureAllConnections,
  closeAllConnections,
  cleanupUser,
  generateValidPassword,
  waitForCaptcha,
  fillRegistrationForm,
  getCaptchaText,
  getActivationCode,
  getUserByLogin,
  getUserStatus,
  loadGen,
  logOut,
  logIn,
  navigateToMenuItem,*/
  blurPage,
  focusPage,
  //setupSWInterceptors,
  //getPushServerPort
  //cleanupRedis,
} from './helpers';

/**
 * Закрытие всех модальных окон
 */
export async function closeModals(page: Page): Promise<void> {
  let maxAttempts = 10;
  while (maxAttempts-- > 0) {
    const openModals = page.locator('.modal.show');
    const total = await openModals.count();
    if (total === 0) break;
    // Ищем первую действительно видимую модалку, начиная с последней (верхней)
    let visibleModal = null;
    for (let i = total - 1; i >= 0; i--) {
      const modal = openModals.nth(i);
      if (await modal.isVisible()) {
        visibleModal = modal;
        break;
      }
    }
    if (!visibleModal) {
      // Все .modal.show скрыты через visibility: hidden – выходим
      break;
    }
    // Селекторы кнопок закрытия (можно расширить)
    const closeSelectors = ['button.close'].join(', ');
    // Ищем кнопку внутри видимой модалки
    const closeButton = visibleModal
      .locator(closeSelectors)
      .first();
    if (await closeButton.isVisible({ timeout: 500 })) {
      const countBefore = await page.locator('.modal.show').count();
      await closeButton.click({ timeout: 1_000 });
      // Ждём, пока кол-во .modal.show уменьшится — модалка реально закрылась
      await page.waitForFunction(
        (prev) => document.querySelectorAll('.modal.show').length < prev,
        countBefore,
        { timeout: 3_000 }
      ).catch(() => {});   // не критично, если не дождалась — цикл повторится
    } else {
      // Если кнопка не нашлась – можно добавить fallback (например, клик по backdrop)
      // или просто пропустить, чтобы не зациклиться
      break;
    }
  }
}

/**
 * Закрывает AlertPlus / ConfirmPlus / обычные alert-модалки по тексту.
 */
export async function dismissAlert(page: Page, text?: RegExp): Promise<void> {
  const alerts = page.locator('.modal.show').filter({ hasText: text ?? /./ });
  const count = await alerts.count();

  for (let i = count - 1; i >= 0; i--) {
    const alert = alerts.nth(i);
    if (!(await alert.isVisible().catch(() => false))) continue;

    const ok = alert
      .locator('button')
      .filter({ hasText: /OK|Ок|ОК|Закрыть|Подтвердить|^\s*Да\s*$/i })
      .first();

    if (await ok.isVisible().catch(() => false)) {
      const countBefore = await page.locator('.modal.show').count();
      await ok.click({ timeout: 1_000 });      
      // Ждём, пока кол-во .modal.show уменьшится — модалка реально закрылась
      await page.waitForFunction(
        (prev) => document.querySelectorAll('.modal.show').length < prev,
        countBefore,
        { timeout: 3_000 }
      ).catch(() => {});   // не критично, если не дождалась — цикл повторится
    }
  }
}

/**
 * Автоматически переходит в раздел "Контакты" через сайдбар
 */
export async function goToContacts(page: Page): Promise<void> {
  // 1. Проверяем, находимся ли мы уже на странице контактов (таблица aside-contacts видима)
  const contactsTable = page.locator('table#aside-contacts');
  const isOnContactsPage = await contactsTable.isVisible({ timeout: 2_000 }).catch(() => false);

  if (!isOnContactsPage) {
    // 2. Если сайдбар свёрнут (collapsed), разворачиваем его
    // В Main.jsx кнопка открытия меню имеет класс .btn-toggle
    const sidebar = page.locator('.pro-sidebar');
    const isCollapsed = await sidebar.evaluate((el) => 
      el.classList.contains('collapsed')
    ).catch(() => false);

    if (isCollapsed) {
      const menuToggle = page.locator('.btn-toggle').first();
      if (await menuToggle.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await menuToggle.click();
        await page.waitForTimeout(500);
      }
    }

    await closeModals(page);

    // 4. Кликаем по пункту меню "Контакты" в сайдбаре
    // В Aside.jsx: <MenuItem icon={<TiContacts/>}>
    //   <span className='menu_item_txt'>Контакты</span>
    //   <a onClick={() => { window.location.hash='videochatgen'; setMenuType('videoChat'); }} />
    // </MenuItem>
    const contactsMenuItem = page.locator('.pro-sidebar .pro-menu-item')
      .filter({ hasText: /Контакты/i })
      .first();

    await expect(contactsMenuItem).toBeVisible({ timeout: 5_000 });
    await contactsMenuItem.click();

    // В Aside.jsx SidebarContent отображается при menuType === 'videoChat'
    await expect(contactsTable).toBeVisible({ timeout: 15_000 });
    // Или ждём появления кнопок действий (add/delete/edit)
    await expect(
      page.locator('div.react-bootstrap-table > ul[data-tab-id="aside-contacts"]').first()
    ).toBeVisible({ timeout: 5_000 });
  }
  else {
    await closeModals(page);
  }
}

/**
 * Открывает модалку поиска контактов.
 * Автоматически переходит в раздел "Контакты" через сайдбар, если нужно.
 */
export async function openAddContactModal(page: Page): Promise<void> {
  await goToContacts(page);
  // 6. Ищем кнопку "Добавить контакт" в тулбаре таблицы
  // В вашем TableAPI это li с классом tableSQLaddRow и id=aside-contacts
  const addButton = page.locator(
    '.react-bootstrap-table li#aside-contacts.li_cons.li_cons_top.tableSQLaddRow'
  ).first();

  await expect(addButton).toBeVisible({ timeout: 10_000 });
  await addButton.click();

  // 7. Ждём появления модалки поиска именно с заголовком "Поиск контактов"
  // В Aside.jsx: header: getHeader(tabViewContactsType) → "Поиск контактов"
  // Это защищает от ложного срабатывания, если открыта другая модалка (например, приглашение)
  const searchModal = page.locator('.modal.show').filter({
    has: page.locator('.modal-header, .modal-title').filter({ hasText: /Поиск/i })
  }).first();

  await expect(searchModal).toBeVisible({ timeout: 10_000 });
}

/**
 * Ищет контакт по логину через форму поиска
 */
export async function searchContactByLogin(page: Page, login: string): Promise<void> {
  const modal = page.locator('.modal.show');
  await expect(modal).toBeVisible();
  
  // В модалке поиска переключаемся на вкладку "Контакты" если нужно
  const contactsTab = modal.getByRole('tab', { name: /Контакты/i });
  if (await contactsTab.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await contactsTab.click();
  }
  
  // Находим поле логина и заполняем
  const loginInput = modal.locator('input#inputLogin').first();
  await loginInput.fill(login);
  
  // Кликаем "Найти"
  const searchBtn = modal.locator('button').filter({ hasText: /Найти/i }).first();
  await searchBtn.click();
  
  // 1. Определяем локаторы для обоих возможных исходов
  const resultBlock = modal.locator('.container-fluid').filter({ hasText: login }).first();
  // AlertPlus может рендериться как .modal.show или .alert-plus
  const alertBlock = page.locator('.modal.show')
    .filter({ hasText: /Не найдено|Ничего не найдено/i })
    .first();

  // 2. Ждём появления ОДНОГО ИЗ ДВУХ элементов (результат ИЛИ алерт)
  await expect(resultBlock.or(alertBlock)).toBeVisible({ timeout: 15_000 });

  // 3. Если появился алерт (контакт не найден/заблокирован), закрываем только его
  if (await alertBlock.isVisible({ timeout: 1_000 }).catch(() => false)) {
    // Ищем кнопку подтверждения/закрытия внутри самого алерта
    const closeBtn = alertBlock.locator('button').filter({ hasText: /OK|Ок|Закрыть/i }).first();
    if (await closeBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await closeBtn.click();
    } else {
      // Если текстовой кнопки нет, пробуем закрыть через иконку-крестик
      const closeIcon = alertBlock.locator('button.close').first();
      if (await closeIcon.isVisible({ timeout: 1_000 }).catch(() => false)) {
        await closeIcon.click();
      }
    }
    // Убеждаемся, что алерт исчез
    await expect(alertBlock).toBeHidden({ timeout: 5_000 });
  }
}

/**
 * Добавляет найденный контакт (кликает "Добавить" в результатах поиска)
 */
export async function addFoundContact(page: Page): Promise<void> {
  const modal = page.locator('.modal.show');
  
  // Ищем кнопку "Добавить" в результатах поиска (в ContactsView)
  const addButton = modal.locator('button').filter({ hasText: /^Добавить$/i }).first();
  await expect(addButton).toBeVisible({ timeout: 5_000 });
  await addButton.click();
  
  // Ждём закрытия модалки или появления уведомления
  await expect(modal).toBeHidden({ timeout: 15_000 });
}

/**
 * Ожидает и обрабатывает приглашение добавить контакт
 * @param action - 1 = принять, 2 = отказать, 3 = заблокировать
 */
export async function handleContactInvitation(
  page: Page,
  action: 'accept' | 'reject' | 'block'
): Promise<void> {
  // Ждём появления модалки подтверждения (открывается автоматически при получении WebSocket-события)
  // В Aside.jsx: refWinModalArr.current.add с заголовком "Подтверждение добавления..."
  const invitationModal = page.locator('.modal.show').filter({
    hasText: /Подтверждение добавления/i
  });
  
  await expect(invitationModal.first()).toBeVisible({ timeout: 30_000 });
  const modal = invitationModal.first();
  
  let buttonText: RegExp;
  switch (action) {
    case 'accept':
      buttonText = /^Добавить$/i;
      break;
    case 'reject':
      buttonText = /^Отказать$/i;
      break;
    case 'block':
      buttonText = /^Заблочить$/i;
      break;
  }
  
  const actionButton = modal.locator('button').filter({ hasText: buttonText }).first();
  await expect(actionButton).toBeVisible({ timeout: 5_000 });
  await actionButton.click();
  
  // Ждём закрытия модалки
  await expect(modal).toBeHidden({ timeout: 15_000 });
}

/**
 * Открывает окно "Информация о контакте" кликом по аватару автора сообщения в открытом чате
 * (Chat.jsx → Aside.blockPhotoUser → getDataContact → ContactsView).
 * Аватар выводится только у первого сообщения серии одного автора,
 * поэтому перед msgText должно быть сообщение другого автора.
 * Возвращает локатор открытого модального окна.
 */
export async function openUserInfoFromChatMsg(
  page: Page,
  msgText: string,
  userFio: string
): Promise<Locator> {
  const msgGroup = page
    .locator('div.chat-msg-group')
    .filter({ has: page.locator('div.autor-other').filter({ hasText: userFio }) })
    .filter({ hasText: msgText })
    .last();
  await expect(
    msgGroup,
    `Сообщение "${msgText}" от "${userFio}" с аватаром автора должно отображаться в чате`
  ).toBeVisible({ timeout: 15_000 });

  const avatar = msgGroup.locator('div.userIco.chatPhotoOther').first();
  await expect(avatar).toBeVisible({ timeout: 5_000 });
  await avatar.click();

  const modal = page
    .locator('.modal.show')
    .filter({ hasText: /Информация о контакте/ })
    .filter({ hasText: userFio })
    .last();
  await expect(modal, `Должно открыться окно с информацией о пользователе "${userFio}"`)
    .toBeVisible({ timeout: 10_000 });
  return modal;
}

/**
 * Кнопка "Добавить в контакты" в окне информации о пользователе (ContactsView)
 */
export function addToContactsButton(modal: Locator): Locator {
  return modal.locator('button').filter({ hasText: /^Добавить в контакты$/ });
}

/**
 * Открывает чат с указанным контактом (по клику на него в сайдбаре)
 */
export async function openChatWithContact(page: Page, contactFio: string): Promise<void> {
  await goToContacts(page);
  // Ищем контакт в списке (в Aside.jsx: tableAPIObj с tab_id: "aside-contacts")
  const contactRow = page.locator('table#aside-contacts tbody tr, .pro-sidebar .chatControls')
    .filter({ hasText: contactFio })
    .first();
  
  await expect(contactRow).toBeVisible({ timeout: 10_000 });
  await contactRow.click();

    // Ждём появления любого модального окна, которое нужно закрыть
    const warningModal = page.locator('.modal.show'); // или более точный селектор
    await warningModal.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {
    // Если окно не появилось — не страшно, продолжаем
    });
    //закрываем возможное диалоговое окно с предупреждением  о невозможности отправки аудио/видео
    await closeModals(page);
  
  // Ждём открытия чата (появление поля ввода сообщения)
  await expect(page.locator('#chat-input, textarea[placeholder*="сообщение"]').first())
    .toBeVisible({ timeout: 15_000 });
  ;
}

/**
 * Отправляет текстовое сообщение в текущем открытом чате
 */
export async function sendMessage(page: Page, messageText: string): Promise<void> {
  const chatInput = page.locator('#chat-input').first();
  await expect(chatInput).toBeVisible({ timeout: 5_000 });
  
  await chatInput.fill(messageText);
  
  // Кликаем кнопку отправки (IoIosSend) или нажимаем Enter
  const sendButton = page.locator('[title="Отправить сообщение"]').first();
  if (await sendButton.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await sendButton.click();
  } else {
    await chatInput.press('Enter');
  }
  
  // Ждём появления отправленного сообщения в чате
  await expect(page.locator('.chat-message').filter({ hasText: messageText }).first())
    .toBeVisible({ timeout: 10_000 });
}

/**
 * Ожидает получения сообщения от собеседника в текущем чате
 */
export async function waitForIncomingMessage(page: Page, expectedText: string): Promise<void> {
  // Ждём появления сообщения в чате, которое НЕ принадлежит текущему пользователю
  // (сообщения собеседника имеют класс 'other-message' или не имеют 'user-message')
  const incomingMessage = page.locator('.chat-message.other-message, .chat-message:not(.user-message)')
    .filter({ hasText: expectedText })
    .first();
  
  await expect(incomingMessage).toBeVisible({ timeout: 30_000 });
}

/**
 * Возвращает количество непрочитанных сообщений для контакта в списке
 */
export async function getUnreadMessagesCount(page: Page, contactFio: string): Promise<number> {
  const contactRow = page.locator('table#aside-contacts tbody tr, .pro-sidebar .chatControls')
    .filter({ hasText: contactFio })
    .first();
  
  const badge = contactRow.locator('.unread-badge').first();
  if (await badge.isVisible({ timeout: 2_000 }).catch(() => false)) {
    const text = await badge.textContent();
    return parseInt(text?.trim() || '0', 10);
  }
  return 0;
}

/**
 * Проверяет статус контакта в списке (1=активный, 2=ожидает подтверждения)
 */
export async function getContactStatus(page: Page, contactFio: string): Promise<string> {
  const contactRow = page.locator('table#aside-contacts tbody tr')
    .filter({ hasText: contactFio })
    .first();
  
  const statusText = await contactRow.locator('.name').first().textContent();
  if (statusText?.includes('на подтверждении')) return 'pending';
  return 'active';
}

/**
 * Удаляет контакт через контекстное меню/кнопку "Удалить"
 */
export async function removeContact(page: Page, contactFio: string): Promise<void> {
  // Выбираем контакт в таблице
  const contactRow = page.locator('table#aside-contacts tbody tr')
    .filter({ hasText: contactFio })
    .first();
  
  await contactRow.click();
  
  // Ищем кнопку "Удалить" в тулбаре таблицы
  const deleteButton = page.locator('.react-bootstrap-table-tool-bar button, a[title*="Удалить"], a[title*="Покинуть"]')
    .filter({ hasText: /Удалить|Покинуть/i })
    .first();
  
  if (await deleteButton.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await deleteButton.click();
    
    // Подтверждаем в модалке
    const confirmModal = page.locator('.modal.show');
    const confirmBtn = confirmModal.locator('button').filter({ hasText: /Да|OK|Ok|Подтвердить/i }).first();
    if (await confirmBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await confirmBtn.click();
    }
    
    await expect(confirmModal).toBeHidden({ timeout: 10_000 });
  }
}

/**
 * Разблокирует пользователя в разделе "Заблокированные пользователи"
 * @param userFio - ФИО пользователя, которого нужно разблокировать
 */
export async function unblockUser(page: Page, userFio: string): Promise<void> {
  // 1. Убеждаемся, что пользователь присутствует в списке заблокированных
  // В BlockUsers.jsx используется ContactsView, который рендерит каждого пользователя
  // внутри своего Container fluid с Row-ами информации
  const userBlock = page.locator('.container-fluid').filter({ hasText: userFio }).first();
  await expect(userBlock).toBeVisible({ timeout: 10_000 });  
  // 2. Находим кнопку "Разблокировать"
  // В рамках теста User2 заблокировал только User1, поэтому кнопка будет одна.
  // Для универсальности можно было бы использовать evaluate() для поиска кнопки 
  // в том же родительском контейнере, что и ФИО, но .first() здесь достаточно.
  const unblockBtn = page.locator('button').filter({ hasText: /^Разблокировать$/i }).first();
  await expect(unblockBtn).toBeVisible({ timeout: 5_000 });
  await unblockBtn.click();  
  // 3. Ждём, пока пользователь исчезнет из списка 
  // (в BlockUsers.jsx после успешного api.chat.unBlockUser элемент удаляется из state.items)
  await expect(userBlock).toBeHidden({ timeout: 10_000 });
}

/**
 * Открывает форму создания группы/канала, заполняет её и нажимает "Сохранить".
 * Результат сохранения не проверяет (успех ждёт createGroup, отказ - вызывающий тест).
 */
export async function submitNewGroupForm(
  page: Page,
  groupName: string,
  groupSysname: string = '',
  type: 'group' | 'channel' = 'group',
  isPrivate: boolean = true
): Promise<void> {
    await goToContacts(page);
    
    // Открываем модалку поиска/добавления
    const addButton = page.locator('.react-bootstrap-table li#aside-contacts.li_cons.li_cons_top.tableSQLaddRow').first();
    await expect(addButton).toBeVisible({ timeout: 10_000 });
    await addButton.click();
    
    const searchModal = page.locator('.modal.show').first();
    await expect(searchModal).toBeVisible({ timeout: 10_000 });
    
    // Переключаемся на вкладку "Группы"
    const groupsTab = searchModal.getByRole('tab', { name: (type==='group')?'Группы':'Каналы' });
    await groupsTab.click();
    
    //явно ищем активную панель чтобы на ней нажать кнопку "создать"
    const activeTab=searchModal.locator('div.fade.tab-pane.active.show');
    // Нажимаем "Создать"
    const createBtn = activeTab.locator('button').filter({ hasText: /^Создать$/ }).first();
    await createBtn.click();
    
    // Ждем модалку редактирования группы (Stage 1)
    const editModal = page.locator('.groupeEditStage1.modal.show').first();
    await expect(editModal).toBeVisible({ timeout: 10_000 });
    
    // Заполняем поля (Наименование и Системное имя/URL)
    // Так как форма генерируется динамически, находим текстовые инпуты
    const nameIn = editModal.locator('input#groupName');
    await nameIn.fill(groupName);
    if (!isPrivate) {
      /*переключаем "Доступность" на "Публичная"*/
      await editModal.locator('#groupIsPublicPrivate_1').check();
      const sysnameIn = editModal.locator('input#groupSysname'); //для приватной группы сис.имя заполняется автоматом хешем
      await sysnameIn.fill(groupSysname);
    }  
    // Сохраняем группу
    const saveBtn = editModal.locator('button').filter({ hasText: /Сохранить|Создать|Далее/ }).first();
    await saveBtn.click();
}

/**
 * Создает новую группу через интерфейс поиска/добавления
 */
export async function createGroup(
  page: Page,
  groupName: string,
  groupSysname: string = '',
  type: 'group' | 'channel' = 'group',
  isPrivate: boolean = true
): Promise<void> {
    await submitNewGroupForm(page, groupName, groupSysname, type, isPrivate);

    // Ждем алерт об успешном создании
    const alert = page.locator('div.fade.modal.show').filter({ hasText: /Группа создана|Канал создан|Изменения сохранены/ }).first();
    await expect(alert).toBeVisible({ timeout: 10_000 });
    //закрываем алерт
    const butOk=alert.locator('button').filter({ hasText: /OK/ }).first();
    if (await butOk.isVisible({ timeout: 500 })) {
      await butOk.click({ timeout: 1_000 });
      await expect(alert).toBeHidden({ timeout: 3_000 });
    }  
    await closeModals(page);    
    // Ждем появления группы в сайдбаре
    await expect(page.locator('table#aside-contacts').getByText(groupName).first()).toBeVisible({ timeout: 10_000 });
}

/**
 * Добавляет пользователя в созданную группу
 */
export async function addUserToGroup(page: Page, groupName: string, userFio: string): Promise<void> {
    await goToContacts(page);
    
    // Кликаем по группе в сайдбаре, чтобы открыть чат
    const groupRow = page.locator('table#aside-contacts tbody tr').filter({ hasText: groupName }).first();
    await expect(groupRow).toBeVisible({ timeout: 5_000 });
    await groupRow.click();
    
    // Ждем заголовок чата и кликаем по названию группы, чтобы открыть настройки
    const chatHeaderName = page.locator('.chat-app header .chatControls .name').filter({ hasText: groupName }).first();
    await expect(chatHeaderName).toBeVisible({ timeout: 10_000 });
    await chatHeaderName.click();
    
    const editModal = page.locator('.groupeEditStage1.modal.show').first();
    await expect(editModal).toBeVisible({ timeout: 10_000 });
    
    // Переходим в раздел "Участники"
    const membersBtn = editModal.locator('button').filter({ hasText: /^Участники$/ }).first();
    await membersBtn.click();
    
    const membersModal = page.locator('.groupeEditStage2.modal.show').first();
    await expect(membersModal).toBeVisible({ timeout: 10_000 });
    
    // Нажимаем кнопку добавления в тулбаре таблицы участников
    const addMemberBtn = membersModal.locator('li.tableSQLaddRow').first();
    await addMemberBtn.click();
    
    const addUsersModal = page.locator('.groupeEditStage3.modal.show').first();
    await expect(addUsersModal).toBeVisible({ timeout: 10_000 });
    
    // Выбираем пользователя в списке контактов
    const userRow = addUsersModal.locator('table tbody tr').filter({ hasText: userFio }).first();
    await expect(userRow).toBeVisible({ timeout: 10_000 });
    await userRow.click(); // clickToSelect: true
    
    // Подтверждаем добавление
    const submitBtn = addUsersModal.locator('button').filter({ hasText: /^Добавить$/ }).first();
    await submitBtn.click();
    
    // Ждем алерт об успешной отправке приглашения
    const alert = page.locator('div.modal.show').filter({ hasText: /Приглашение.*успешно/ }).first();
    await expect(alert).toBeVisible({ timeout: 15_000 });
    
    await closeModals(page);
}

/**
 * Обрабатывает модальное окно приглашения в группу
 */
export async function handleGroupInvitation(page: Page, action: 'accept' | 'reject' | 'blockUserAndGroup' | 'blockUser' | 'blockGroup'): Promise<void> {
    const invModal = page.locator('.modal.show').filter({ hasText: /Подтверждение вступления в/i }).first();
    await expect(invModal).toBeVisible({ timeout: 30_000 });
    
    if (action === 'accept') {
        await invModal.locator('button').filter({ hasText: /^Принять$/ }).first().click();
    } else if (action === 'reject') {
        await invModal.locator('button').filter({ hasText: /^Отказать$/ }).first().click();
    } else {
        // Открываем выпадающий список "Заблокировать"
        const dropdownToggle = invModal.locator('button.dropdown-toggle').filter({ hasText: /Заблокировать/ }).first();
        await dropdownToggle.click();
        
        let itemText = '';
        if (action === 'blockUserAndGroup') itemText = 'Пользователя и группу';
        else if (action === 'blockUser') itemText = 'Пользователя';
        else if (action === 'blockGroup') itemText = 'Группу';
        
        const dropdownItem = page.locator('.show.dropdown.btn-group a.dropdown-item').filter({ hasText: itemText }).first();
        await dropdownItem.click();
    }
    
    await expect(invModal).toBeHidden({ timeout: 15_000 });
}

/**
 * Открывает чат группы
 */
export async function openChatWithGroup(page: Page, groupName: string): Promise<void> {
    await goToContacts(page);
    const groupRow = page.locator('table#aside-contacts tbody tr').filter({ hasText: groupName }).first();
    await expect(groupRow).toBeVisible({ timeout: 10_000 });
    await groupRow.click();
    await closeModals(page);
    await expect(page.locator('#chat-input').first()).toBeVisible({ timeout: 15_000 });
}

// Проверяем до возврата фокуса, чтобы подгрузка истории при активации не скрыла потерю события WS.
export async function expectBackgroundMessage(sender: Page, receiver: Page, text: string): Promise<void> {
  const msgId=await getMsgIdByText(sender,text);
  const groupId=Number(new URL(sender.url()).hash.split('/')[2]);
  expect(groupId).toBeGreaterThan(0);
  await expect.poll(()=>receiver.evaluate(text=>{
    const messages=Array.from(document.querySelectorAll('#chatMessages .other-message[data-msgid]'))
      .filter(el=>el.textContent?.includes(text));
    const pushes=((window as any).__receivedPushes || []).filter((p: any)=>
      p.title?.includes('Новое сообщение') && p.options?.body?.includes(text));
    return {
      visibility:document.visibilityState,
      chat:Number(location.hash.split('/')[2]),
      messages:messages.map(el=>[el.getAttribute('data-msgid'),el.getAttribute('data-msgstate')]),
      pushes:pushes.map((p: any)=>[p.options.data?.groupId,String(p.options.data?.msgId)])
    };
  },text),{timeout:15_000}).toEqual({
    visibility:'hidden',chat:groupId,messages:[[msgId,'2']],pushes:[[groupId,msgId]]
  });
}

export async function sendMsgCheck(
  typeCheck: 'visHid' | 'visVis' | 'pwaPush',
  page1: Page, 
  page2: Page, 
  context2: BrowserContext,
  contactName: string
): Promise<void> {
  const msgText=`sendMsgCheck: ${typeCheck} test ${Date.now()}`;
  if (typeCheck==='visVis') {
    await test.step('Убеждаемся, что окно User2 активно', async () => {
      await page2.bringToFront();
      // Ждём реальный visible
      await page2.waitForFunction(() => {
        return document.visibilityState === 'visible';
      }, undefined, {
        timeout: 10_000,
        polling: 300,
      });
    });
  }
  else if (typeCheck==='pwaPush') {
    await test.step('Закрываем вкладку User2', async () => {
        await page2.goto('about:blank');
        await page2.waitForFunction(() => document.readyState === 'complete');
        await page2.waitForTimeout(1000);
        //добавить явную проверку по БД что нет активных соединений
    });
    clearReceivedPushes(); // Очищаем перед отправкой
  }    

  const blankPage=(typeCheck==='visHid')?await blurPage(page2,context2):null;
  try {
    await test.step('Отправляем сообщение',()=>sendMessage(page1,msgText));
    if (blankPage) {
      await test.step('В фоне пришли уведомление и непрочитанное сообщение в тот же чат',
        ()=>expectBackgroundMessage(page1,page2,msgText));
    }
  } finally {
    if (blankPage) {
      await focusPage(page2,blankPage);
    }
  }
  if (typeCheck==='visVis') {
    await test.step('Проверка: Push-уведомление НЕ показано', async () => {
      // Ждём появления сообщения в чате (значит WS доставил)
      await expect(
        page2.locator('.chat-message').filter({ hasText: msgText }).first()
      ).toBeVisible({ timeout: 15_000 });
      // Затем небольшая пауза и проверяем что push НЕ пришёл
      await page2.waitForTimeout(500); // минимальный зазор для негативной проверки
      const pushes = await page2.evaluate(() => (window as any).__receivedPushes || []);
      // Ищем нежелательное уведомление среди всех полученных
      const unwantedPush = pushes.find(p => 
        p.title?.includes('Новое сообщение') && 
        p.options?.body?.includes(msgText)
      );
      // Если нашли — выводим подробную диагностику
      if (unwantedPush) {
        console.log('❌ Найдено нежелательное push-уведомление:', JSON.stringify(unwantedPush, null, 2));
        console.log('Все полученные push-уведомления:', JSON.stringify(pushes, null, 2));
      }
      expect(
        unwantedPush,
        `Не ожидалось push-уведомление с заголовком "Новое сообщение" и телом, содержащим "${msgText}" (т.к. чат активен), но оно было получено. Всего уведомлений: ${pushes.length}`
      ).toBeUndefined();
    });
  }
  else if (typeCheck==='pwaPush') {
    await test.step('Проверяем, что бэкенд Л1 отправил push на mock server', async () => {
      let pushes;
      await expect.poll(() => {
        pushes=getReceivedPushes();
        return pushes.length
      }, {
        message: 'Бэкенд должен отправить push-уведомление',
        timeout: 10_000,
      }).toBeGreaterThan(0);            
      // Проверяем, что запрос пришел для user2
      const user2Push = pushes.find(p => p.endpoint.includes(`/push/2`));//просто второй пользователь, как выдали в скрипте инициализации теста чтобы различать
      expect(user2Push, 'Push должен быть отправлен для user2').toBeDefined();                                  
      // Тело зашифровано, но мы проверяем, что оно не пустое
      expect(user2Push!.body.length).toBeGreaterThan(0);            
      console.log(`[Test] Push успешно получен от бэкенда Л1`);
      console.log(`[Test] Endpoint: ${user2Push!.endpoint}`);
    });
  }    

  await test.step('Возвращаем фокус и проверяем авто-прочтение', async () => {
    // Возвращаем фокус странице мессенджера
    if (typeCheck==='pwaPush') {
      await page2.goto('/');
      await expect(page2.locator('.pro-sidebar').first()).toBeVisible({ timeout: 10_000 });
      await openChatWithGroup(page2, contactName);
      //await page2.waitForTimeout(3000);
    }
    // Сообщения помечаются прочитанными только когда попадают в область видимости,
    // поэтому перед проверкой бейджа пролистываем ленту сообщений вниз (как setEndChat в Chat.jsx)
    await page2.evaluate(() => {
      const tab = document.getElementById('chatMessages');
      if (!tab) return;
      const div = tab.closest('div');
      const html = document.querySelector('html');
      if (div) div.scrollTop = div.scrollHeight;
      if (html) html.scrollTop = html.scrollHeight;
    });
    const message=page2.locator('#chatMessages .other-message').filter({hasText:msgText});
    await expect(message).toHaveCount(1);
    await expect(message).toHaveAttribute('data-msgstate','-1',{timeout:10_000});
    // Проверяем, что бейдж непрочитанных исчез (или msgs_count === 0)
    const contactRow = page2.locator('table#aside-contacts tbody tr').filter({ hasText: contactName }).first();
    const badge = contactRow.locator('.unread-badge');
    await expect(badge).toBeHidden({ timeout: 5000 });
  });
}

/**
 * Проверяет сценарии получения приглашения в группу при разных состояниях окна User2.
 * @param typeCheck - 'visHid' (окно неактивно), 'visVis' (окно активно), 'pwaPush' (вкладка закрыта)
 * @param action - 'reject' (отклонить) или 'accept' (принять)
 */
export async function groupInvitationCheck(
  typeCheck: 'visHid' | 'visVis' | 'pwaPush',
  page1: Page,
  page2: Page,
  context2: BrowserContext,
  groupName: string,
  user2Fio: string
): Promise<void> {
  let blankPage: Page | null = null;
  if (typeCheck === 'visHid') {
    await test.step('Делаем окно User2 неактивным (эмуляция потери фокуса)', async () => {
      blankPage = await blurPage(page2, context2);
      const finalState = await page2.evaluate(() => document.visibilityState);
      expect(finalState, 'document.visibilityState должен быть hidden').toBe('hidden');
    });    
  } else if (typeCheck === 'visVis') {
    await test.step('Убеждаемся, что окно User2 активно', async () => {
      await page2.bringToFront();
      const isVisible = await page2.evaluate(() => document.visibilityState === 'visible');
      expect(isVisible).toBe(true);
    });
  } else if (typeCheck === 'pwaPush') {
    await test.step('Закрываем вкладку User2', async () => {
    await page2.goto('about:blank');
    await page2.waitForTimeout(2000);
    });
    clearReceivedPushes(); // Очищаем перед отправкой
  }  
  //обнуляем push сообщения    
  await page2.evaluate(() => {
    (window as any).__receivedPushes = [];
  });

  await test.step('User1 добавляет User2 в группу (отправляет приглашение)', async () => {
    await addUserToGroup(page1, groupName, user2Fio);
    // Даем время на доставку по WS и вызов sendPwaPush -> SW postMessage или на бэкенд
    await page2.waitForTimeout(3000);
  });

  if (typeCheck === 'visHid') {
    await test.step('Проверка: Push-уведомление показано SW (окно неактивно)', async () => {
      const pushes = await page2.evaluate(() => (window as any).__receivedPushes || []);
      const matchingPush = pushes.find((p: any) =>
        p.title?.includes(`Приглашение вступления в группу "${groupName}"`) /*&&
        p.options?.body?.includes(groupName)*/
      );
      if (!matchingPush) {
        console.log('Полученные push-уведомления:', JSON.stringify(pushes, null, 2));
      }
      expect(
        matchingPush,
        `Не найдено push-уведомление с заголовком "Приглашение вступления в" и телом, содержащим "${groupName}". Получено уведомлений: ${pushes.length}`
      ).toBeDefined();  
    });
    await test.step('Возвращаем фокус и отказываемся от приглашения', async () => {
      await focusPage(page2, blankPage);
      await handleGroupInvitation(page2, 'reject');
    });
  } else if (typeCheck === 'visVis') {
    await test.step('Проверка: Push-уведомление НЕ показано (т.к. окно активно)', async () => {
      const pushes = await page2.evaluate(() => (window as any).__receivedPushes || []);
      const unwantedPush = pushes.find((p: any) =>
        p.title?.includes('Приглашение вступления в')
      );
      if (unwantedPush) {
        console.log('❌ Найдено нежелательное push-уведомление:', JSON.stringify(unwantedPush, null, 2));
        console.log('Все полученные push-уведомления:', JSON.stringify(pushes, null, 2));
      }
      expect(
        unwantedPush,
        `Не ожидалось push-уведомление (т.к. окно активно и модалка должна появиться внутри приложения), но оно было получено.`
      ).toBeUndefined();
    });
    await test.step('Соглашаемся на вступление', async () => {
      // При загрузке контактов Aside.jsx автоматически вызовет getGroupMemberAgreement() и покажет модалку
      await handleGroupInvitation(page2, 'accept');
      await goToContacts(page2);
      await expect(page2.locator('table#aside-contacts').getByText(groupName).first()).toBeVisible({ timeout: 15_000 });
    });
  } else if (typeCheck === 'pwaPush') {
    await test.step('Проверяем, что бэкенд Л1 отправил push на mock server', async () => {
      const pushes = getReceivedPushes();
      console.log(`[Test] Получено push-запросов: ${pushes.length}`);
      expect(pushes.length, 'Бэкенд должен отправить push-уведомление').toBeGreaterThan(0);
      const user2Push = pushes.find(p => p.endpoint.includes(`/push/2`));
      expect(user2Push, 'Push должен быть отправлен для user2').toBeDefined();
      expect(user2Push!.body.length).toBeGreaterThan(0);
      console.log(`[Test] Push успешно получен от бэкенда Л1`);
    });    
    await test.step('Возвращаемся в приложение и отказываемся от приглашения', async () => {
      await page2.goto('/');
      await page2.waitForTimeout(2000);
      // Модалка уже должна быть на экране, так как окно активно
      await handleGroupInvitation(page2, 'reject');
    });
  }
}

/**
 * Добавляет пользователя в группу через вкладку "Остальные"
 * (поиск по логину/ФИО/email, а не из списка контактов).
 *
 * @param page      - страница админа/создателя группы (User1)
 * @param groupName - наименование группы
 * @param userData  - данные добавляемого пользователя (login/fio/email)
 */
export async function addUserToGroupFromOtherTab(
  page: Page,
  groupName: string,
  userData: { login: string; fio: string; email: string }
): Promise<void> {
  await goToContacts(page);

  // 1. Открываем чат группы (клик по группе в сайдбаре)
  const groupRow = page
    .locator('table#aside-contacts tbody tr')
    .filter({ hasText: groupName })
    .first();
  await expect(groupRow).toBeVisible({ timeout: 10_000 });
  await groupRow.click();

  // Закрываем возможные модалки (например, предупреждение о медиа-устройствах)
  await closeModals(page);

  // 2. Кликаем по названию группы в шапке чата → откроется окно редактирования (Stage1)
  const chatHeaderName = page
    .locator('.chat-app header .chatControls .name')
    .filter({ hasText: groupName })
    .first();
  await expect(chatHeaderName).toBeVisible({ timeout: 10_000 });
  await chatHeaderName.click();

  const editModal = page.locator('.groupeEditStage1.modal.show').first();
  await expect(editModal).toBeVisible({ timeout: 10_000 });

  // 3. Переходим в "Участники" (Stage2)
  const membersBtn = editModal
    .locator('button')
    .filter({ hasText: /^Участники$/ })
    .first();
  await expect(membersBtn).toBeVisible({ timeout: 5_000 });
  await membersBtn.click();

  const membersModal = page.locator('.groupeEditStage2.modal.show').first();
  await expect(membersModal).toBeVisible({ timeout: 10_000 });

  // 4. Нажимаем кнопку добавления участника (Stage3)
  const addMemberBtn = membersModal.locator('li.tableSQLaddRow').first();
  await expect(addMemberBtn).toBeVisible({ timeout: 10_000 });
  await addMemberBtn.click();

  const addUsersModal = page.locator('.groupeEditStage3.modal.show').first();
  await expect(addUsersModal).toBeVisible({ timeout: 10_000 });

  // 5. Переключаемся на вкладку "Остальные"
  const otherTab = addUsersModal.getByRole('tab', { name: /Остальные/i });
  await expect(otherTab).toBeVisible({ timeout: 5_000 });
  await otherTab.click();
  await page.waitForTimeout(500); // ждём отрисовки содержимого вкладки

  // 6. Заполняем поле "Логин" и нажимаем "Найти"
  const loginInput = addUsersModal.locator('input#inputLogin').first();
  await expect(loginInput).toBeVisible({ timeout: 5_000 });
  await loginInput.fill(userData.login);

  const searchBtn = addUsersModal
    .locator('button')
    .filter({ hasText: /^Найти$/ })
    .first();
  await expect(searchBtn).toBeVisible({ timeout: 5_000 });
  await searchBtn.click();

  // 7. Ждём появления найденного пользователя в результатах (ContactsView)
  const resultBlock = addUsersModal
    .locator('.container-fluid')
    .filter({ hasText: userData.fio })
    .first();
  await expect(resultBlock).toBeVisible({ timeout: 15_000 });

  // 8. Нажимаем видимую кнопку "Добавить" (именно в ContactsView, а не в футере)
  const addButtons = addUsersModal
    .locator('button')
    .filter({ hasText: /^Добавить$/ });
  const addButtonsCount = await addButtons.count();

  let visibleAddButton = null;
  for (let i = 0; i < addButtonsCount; i++) {
    const btn = addButtons.nth(i);
    if (await btn.isVisible()) {
      visibleAddButton = btn;
      break;
    }
  }

  expect(
    visibleAddButton,
    'Не найдена видимая кнопка "Добавить" на вкладке "Остальные"'
  ).not.toBeNull();

  await visibleAddButton!.click();

  // 9. Ждём алерт об успешной отправке приглашения
  const alert = page
    .locator('div.modal.show')
    .filter({ hasText: /Приглашение.*успешно/i })
    .first();
  await expect(alert).toBeVisible({ timeout: 15_000 });

  // 10. Закрываем все модалки (алерт → Stage3 → Stage2 → Stage1)
  await closeModals(page);
}

/**
 * Проверяет, что пользователь НЕ может найти приватную группу по названию
 * через стандартный поиск групп.
 */
export async function expectPrivateGroupNotFoundByName(
  page: Page,
  groupName: string
): Promise<void> {
  await goToContacts(page);
  const addButton = page
    .locator('.react-bootstrap-table li#aside-contacts.li_cons.li_cons_top.tableSQLaddRow')
    .first();
  await expect(addButton).toBeVisible({ timeout: 10000 });
  await addButton.click();
  const searchModal = page
    .locator('.modal.show')
    .filter({ hasText: /Поиск/i })
    .first();
  await expect(searchModal).toBeVisible({ timeout: 10000 });
  const groupsTab = searchModal
    .getByRole('tab', { name: /Группы/i })
    //.or(searchModal.locator('.nav-link').filter({ hasText: /Группы/i }))
    .first();
  await groupsTab.click();
  const activePane = searchModal.locator('.tab-pane.active');
  await expect(activePane).toBeVisible({ timeout: 5000 });
  // Первое поле в вкладке "Группы" — наименование группы
  const nameInput = activePane.locator('input').first();
  await nameInput.fill(groupName);
  const findButton = activePane
    .locator('button')
    .filter({ hasText: /Найти/i })
    .first();
  await findButton.click();
  const sText=/Ничего не найдено/i;
  const notFoundAlert = page
    .locator('.modal.show')
    .filter({ hasText:  sText})
    .first();
  await expect(notFoundAlert).toBeVisible({ timeout: 15000 });
  await dismissAlert(page, sText);
  await page.keyboard.press('Escape').catch(() => {});
  await closeModals(page);
}

/**
 * Получает специальную ссылку группы из окна просмотра/редактирования группы.
 * Если по DOM ссылка не найдена — fallback через БД (chat_groups.sysname).
 */
export async function getGroupInviteLink(
  page: Page,
  groupName: string
): Promise<string> {
  await openChatWithGroup(page, groupName);
  const headerName = page
    .locator('.chat-app header .chatControls .name')
    .filter({ hasText: groupName })
    .first();
  await expect(headerName).toBeVisible({ timeout: 10000 });
  await headerName.click();
  const editModal = page.locator('.groupeEditStage1.modal.show').first();
  await expect(editModal).toBeVisible({ timeout: 10000 });  
  const linkLocator = editModal
    .locator('a[title="Скопировать ссылку в буфер обмена"]')
    .first();
  await expect(linkLocator).toBeVisible({ timeout: 10000 });
  const protocol = new URL(page.url()).protocol;    
  const linkText = `${protocol}//${await linkLocator.textContent()}`;  
  await closeModals(page);
  return linkText;    
}

/**
 * User3 переходит по специальной ссылке группы и подаёт заявку на вступление.
 * После подачи заявки проверяем, что группа появилась в контактах со статусом
 * "на подтверждении".
 */
export async function joinGroupByInviteLink(
  page: Page,
  link: string,
  groupName: string
): Promise<void> {
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await expect(
    page.locator('.pro-sidebar, .modal.show').first()
  ).toBeVisible({ timeout: 5000 });
  const joinButton = page
    .locator('button')
    .filter({
      hasText:
        /Отправить заявку на вступление в/i
    })
    .first();
  await expect(joinButton).toBeVisible({ timeout: 25000 });
  await joinButton.click();
  // Если есть дополнительное подтверждение
  const confirm = page
    .locator('.modal.show')
    .filter({ hasText: /Заявка на вступление отправлена/i })
    .first();
  if (await confirm.isVisible({ timeout: 3000 }).catch(() => false)) {
    // Мониторим появление группы в списке контактов со статусом "на подтверждении"
    // Проверка повторяется каждые 500 мс в течение 5 секунд
    await expect(async () => {
      // Закрываем возможные alert-модалки ("Заявка на вступление отправлена" и т.п.)
      await closeModals(page);
      const row = page
        .locator('table#aside-contacts tbody tr')
        .filter({ hasText: groupName })
        .first();
      await expect(row).toBeVisible({ timeout: 1000 });
      await expect(row).toContainText(/на подтверждении/i, { timeout: 1000 });
    }).toPass({ timeout: 5000, intervals: [500] });
  }
}

/**
 * Проверяет, что сообщение "Заявка на вступление от пользователя ..."
 * видно только админу, а другому участнику группы не видно.
 */
export async function expectJoinRequestInChatOnlyForAdmin(
  pageAdmin: Page,
  pageOther: Page,
  userFio: string
): Promise<void> {
  const requestText = 'Заявка на вступление от пользователя';
  const adminMsg = pageAdmin
    .locator('.chat-message')
    .filter({ hasText: requestText })
    .filter({ hasText: userFio })
    .last();
  await expect(adminMsg).toBeVisible({ timeout: 30000 });
  // У админа в этом сообщении должна быть кнопка "Добавить"
  await expect(
    adminMsg.locator('button').filter({ hasText: /^Добавить$/i }).first()
  ).toBeVisible({ timeout: 10000 });
  // У обычного участника такой заявки быть не должно
  const otherMsg = pageOther
    .locator('.chat-message')
    .filter({ hasText: requestText })
    .filter({ hasText: userFio })
    .first();
  await expect(otherMsg).not.toBeVisible({ timeout: 5000 });
}

/**
 * Админ одобряет заявку на вступление прямо из сообщения в чате.
 */
export async function approveJoinRequestInGroupChat(
  page: Page,
  userFio: string
): Promise<void> {
  const msg = page
    .locator('.chat-message')
    .filter({ hasText: 'Заявка на вступление от пользователя' })
    .filter({ hasText: userFio })
    .last();
  await expect(msg).toBeVisible({ timeout: 20000 });
  const addBtn = msg
    .locator('button')
    .filter({ hasText: /^Добавить$/i })
    .first();
  await addBtn.click();
  const approvedMsg = page
    .locator('.chat-message')
    .filter({ hasText: 'на вступление одобрена' })
    .filter({ hasText: userFio })
    .last();
  await expect(approvedMsg).toBeVisible({ timeout: 25000 });
}

/**
 * Проверяет, что группа стала активной у пользователя:
 * группа есть в списке контактов и больше не имеет статуса "на подтверждении".
 */
export async function expectGroupActiveInContacts(
  page: Page,
  groupName: string
): Promise<void> {
  await dismissAlert(page, /приняла Вас в свои члены/i);  
  const row = page
    .locator('table#aside-contacts tbody tr')
    .filter({ hasText: groupName })
    .first();
  await expect(row).toBeVisible({ timeout: 5000 });
  await expect(row).not.toContainText(/на подтверждении/i, { timeout: 25000 });
}

/**
 * Пользователь покидает группу через список контактов.
 */
export async function leaveGroup(page: Page, groupName: string): Promise<void> {
  await goToContacts(page);
  const row = page
    .locator('table#aside-contacts tbody tr')
    .filter({ hasText: groupName })
    .first();
  await expect(row).toBeVisible({ timeout: 5000 });
  // Выбираем группу
  await row.click();
  // Кнопка "Покинуть группу" в панели действий таблицы контактов
  const leaveBtn = page.locator('li#aside-contacts.tableSQLdeleteRow').first();
  await expect(leaveBtn).toBeVisible({ timeout: 10000 });
  await leaveBtn.click();
  const confirm = page
    .locator('.modal.show')
    .filter({ hasText: /покинуть группу/i })
    .first();
  await expect(confirm).toBeVisible({ timeout: 10000 });
  const ok = confirm
    .locator('button')
    .filter({ hasText: /OK|Ок|ОК|Подтвердить|^\s*Да\s*$/i })
    .first();
  await ok.click();
  const successAlert = page
    .locator('.modal.show')
    .filter({ hasText: /успешно покинули|покинули группу/i })
    .first();
  await successAlert.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  await dismissAlert(page, /успешно покинули|покинули группу/i);
  const rowAfter = page
    .locator('table#aside-contacts tbody tr')
    .filter({ hasText: groupName })
    .first();
  await expect(rowAfter).toBeHidden({ timeout: 25000 });
}

// ═══════════════════════════════════════════════════════════════════════════
// Общие проверки всплывающих окон (AlertPlus / ConfirmPlus)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Ожидает появления AlertPlus-модалки с указанным текстом и закрывает её.
 */
export async function expectAlertPlus(
  page: Page,
  text: RegExp,
  timeout = 30_000
): Promise<void> {
  const alert = page.locator('.modal.show').filter({ hasText: text }).first();
  await expect(
    alert,
    `Ожидалось модальное окно с текстом ${text}`
  ).toBeVisible({ timeout });
  await dismissAlert(page, text);
  await expect(alert).toBeHidden({ timeout: 10_000 });
}

/**
 * Проверяет, что AlertPlus с указанным текстом НЕ появился (негативная проверка).
 */
export async function expectNoAlertPlus(
  page: Page,
  text: RegExp,
  waitMs = 3_000
): Promise<void> {
  await page.waitForTimeout(waitMs);
  const alert = page.locator('.modal.show').filter({ hasText: text }).first();
  const isVisible = await alert.isVisible().catch(() => false);
  if (isVisible) {
    await dismissAlert(page, text);
  }
  expect(
    isVisible,
    `Не ожидалось модальное окно с текстом ${text}, но оно появилось`
  ).toBe(false);
}

// ═══════════════════════════════════════════════════════════════════════════
// Сообщения: поиск, редактирование (chatSendMsgTxt c edit>0), удаление (chatDelMsgs)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Возвращает локатор сообщения в открытом чате по тексту.
 */
export function chatMessage(page: Page, msgText: string | RegExp): Locator {
  return page.locator('.chat-message').filter({ hasText: msgText }).last();
}

/**
 * react-icons v5 рендерит `title` не атрибутом <svg>, а дочерним элементом <title>,
 * поэтому селектор [title="..."] для иконок не работает.
 */
function svgIcon(scope: Page | Locator, title: string): Locator {
  return scope.locator(`svg:has(> title:text-is("${title}"))`);
}

/**
 * Возвращает data-msgid сообщения (идентификатор chat_msgs.id).
 */
export async function getMsgIdByText(page: Page, msgText: string): Promise<string> {
  const msg = chatMessage(page, msgText);
  await expect(msg).toBeVisible({ timeout: 15_000 });
  const msgId = await msg.getAttribute('data-msgid');
  expect(msgId, 'У сообщения должен быть атрибут data-msgid').toBeTruthy();
  return msgId!;
}

/**
 * Открывает модалку "Действия для сообщения" кликом по телу сообщения.
 * (Chat.jsx: rowEvents.onClick -> getModalActionForMsg)
 */
export async function openMsgActionsModal(page: Page, msgText: string): Promise<Locator> {
  const msg = chatMessage(page, msgText);
  await expect(msg).toBeVisible({ timeout: 15_000 });
  // клик именно по тексту, чтобы не попасть в исключения
  // (a.imgBlockAction, div.yandexMapRoot, svg.msgAddReact, div.oneEmojiBlock)
  await msg.locator('p').first().click();
  const modal = page
    .locator('.modal.show')
    .filter({ hasText: /Действия для сообщения/ })
    .first();
  await expect(modal).toBeVisible({ timeout: 10_000 });
  return modal;
}

/**
 * Редактирует собственное сообщение (chatSendMsgTxt с params.edit>0).
 */
export async function editMessage(
  page: Page,
  oldText: string,
  newText: string
): Promise<void> {
  const modal = await openMsgActionsModal(page, oldText);
  const editBtn = modal.locator('button').filter({ hasText: /^Редактировать$/ }).first();
  await expect(
    editBtn,
    'Кнопка "Редактировать" доступна только автору в течение 1 часа для типов 1/4/6'
  ).toBeVisible({ timeout: 5_000 });
  await editBtn.click();
  await expect(modal).toBeHidden({ timeout: 10_000 });

  const chatInput = page.locator('#chat-input').first();
  await expect(chatInput).toHaveValue(oldText, { timeout: 10_000 });
  await chatInput.fill(newText);

  const sendButton = svgIcon(page, 'Отправить сообщение').first();
  await expect(sendButton).toBeVisible({ timeout: 5_000 });
  await sendButton.click();

  await expect(chatMessage(page, newText)).toBeVisible({ timeout: 15_000 });
}

/**
 * Удаляет собственное сообщение (l1 chatDelMsgs → l2 chat.delMsgs, у получателей - chatBroadcastMsgsDel).
 * Возвращает msgId удалённого сообщения.
 */
export async function deleteMessage(page: Page, msgText: string): Promise<string> {
  const msgId = await getMsgIdByText(page, msgText);
  const modal = await openMsgActionsModal(page, msgText);
  const delBtn = modal.locator('button').filter({ hasText: /^Удалить$/ }).first();
  await expect(delBtn).toBeVisible({ timeout: 5_000 });
  await delBtn.click();

  const confirm = page
    .locator('.modal.show')
    .filter({ hasText: /удалить сообщение/i })
    .first();
  await expect(confirm).toBeVisible({ timeout: 10_000 });
  await confirm.locator('button').filter({ hasText: /^OK$/ }).first().click();

  await expect(confirm).toBeHidden({ timeout: 10_000 });
  await closeModals(page);
  return msgId;
}

/**
 * Проверяет, что сообщение с указанным id отображается как удалённое (stage=2).
 */
export async function expectMessageDeleted(page: Page, msgId: string): Promise<void> {
  const msg = page.locator(`div.chat-message[data-msgid="${msgId}"]`).first();
  await expect(msg).toBeVisible({ timeout: 15_000 });
  await expect(msg).toContainText(/Сообщение удалено/i, { timeout: 15_000 });
}

/**
 * Проверяет, что в чате появилось сервисное сообщение (тип 8..12) с нужным текстом.
 */
export async function expectServiceMessage(
  page: Page,
  text: RegExp,
  timeout = 30_000
): Promise<Locator> {
  const msg = page.locator('.chat-message').filter({ hasText: text }).last();
  await expect(msg, `Ожидалось сервисное сообщение ${text}`).toBeVisible({ timeout });
  return msg;
}

// ═══════════════════════════════════════════════════════════════════════════
// Реакции на сообщения (chatSendMsgReact / chatBroadcastMsgReact)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Ставит реакцию на чужое сообщение через EmojiPicker.
 * @param emojiTitleRu - точное русское название эмодзи (атрибут title в пикере)
 * @param emoji    - сам символ эмоджи (именно он уходит в params.react)
 */
export async function addReactionToMessage(
  page: Page,
  msgText: string,
  emojiTitleRu: string,
  emoji: string
): Promise<void> {
  const msg = chatMessage(page, msgText);
  await expect(msg).toBeVisible({ timeout: 15_000 });
  // svg.msgAddReact рендерится только для сообщений, где autor_id !== user.id
  const addBtn = msg.locator('svg.msgAddReact').first();
  await expect(
    addBtn,
    'Кнопка "Добавить эмоджи" должна быть видна на чужом сообщении'
  ).toBeVisible({ timeout: 10_000 });
  await addBtn.click();

  // react-bootstrap Modal рендерится в портал на document.body
  const picker = page.locator('.modal.show').filter({ hasText: /Выбор эмоджи/ }).first();
  await expect(picker).toBeVisible({ timeout: 10_000 });

  // блок "Недавние" (.last10) тоже содержит a.oneEmoji - исключаем его;
  // выбираем эмодзи по точному русскому названию (атрибут title)
  const emojiLink = picker
    .locator(`div.emoji-picker__groups:not(.last10) a.oneEmoji[title="${emojiTitleRu}"]`)
    .first();
  await expect(emojiLink).toBeVisible({ timeout: 10_000 });
  await emojiLink.click();
  await expect(picker).toBeHidden({ timeout: 10_000 });
}

/**
 * Проверяет наличие реакции (эмоджи + количество) под сообщением.
 */
export async function expectReactionOnMessage(
  page: Page,
  msgText: string,
  emoji: string,
  count = 1
): Promise<void> {
  const msg = chatMessage(page, msgText);
  await expect(msg).toBeVisible({ timeout: 15_000 });
  const block = msg.locator('div.oneEmojiBlock').filter({ hasText: emoji }).first();
  await expect(
    block,
    `Под сообщением "${msgText}" ожидалась реакция ${emoji}`
  ).toBeVisible({ timeout: 20_000 });
  await expect(block.locator('a.maEmojiLength')).toHaveText(String(count), {
    timeout: 10_000,
  });
}

/**
 * Снимает свою реакцию повторным кликом по эмоджи (toggle).
 */
export async function removeReactionFromMessage(
  page: Page,
  msgText: string,
  emoji: string
): Promise<void> {
  const msg = chatMessage(page, msgText);
  const block = msg.locator('div.oneEmojiBlock').filter({ hasText: emoji }).first();
  await expect(block).toBeVisible({ timeout: 10_000 });
  await block.locator('a.maEmojiVal').first().click();
  await expect(block).toBeHidden({ timeout: 15_000 });
}

/**
 * Открывает статистику реакций (клик по счётчику) и проверяет,
 * что в списке отреагировавших есть указанный пользователь.
 */
export async function expectReactionAuthor(
  page: Page,
  msgText: string,
  emoji: string,
  userFio: string
): Promise<void> {
  const msg = chatMessage(page, msgText);
  const block = msg.locator('div.oneEmojiBlock').filter({ hasText: emoji }).first();
  await expect(block).toBeVisible({ timeout: 10_000 });
  await block.locator('a.maEmojiLength').first().click();

  const stat = page.locator('.modal.show').filter({ hasText: /Статистика/ }).first();
  await expect(stat).toBeVisible({ timeout: 15_000 });
  await expect(stat).toContainText(userFio, { timeout: 10_000 });
  await dismissAlert(page, /Статистика/);
}

// ═══════════════════════════════════════════════════════════════════════════
// Отправка нетекстовых сообщений (type 6 - файлы, 7 - точка на карте,
// 3 - аудио, 2 - видео)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Открывает модалку "Добавление контента" (клик по скрепке).
 */
export async function openAddContentModal(page: Page): Promise<Locator> {
  const clip = svgIcon(page, 'Добавить документ').first();
  await expect(clip).toBeVisible({ timeout: 10_000 });
  await clip.click();
  const modal = page
    .locator('.modal.show')
    .filter({ hasText: /Добавление контента/ })
    .first();
  await expect(modal).toBeVisible({ timeout: 10_000 });
  return modal;
}

/**
 * Переключает "Тип контента" в модалке добавления контента.
 * react-bootstrap-multiselect: кнопка .multiselect.dropdown-toggle + li в .multiselect-container
 */
async function selectContentType(page: Page, modal: Locator, label: RegExp): Promise<void> {
  const toggle = modal
    .locator('span.multiselect-native-select button.multiselect.dropdown-toggle')
    .first();
  await expect(toggle).toBeVisible({ timeout: 5_000 });
  await toggle.click();
  const option = page
    .locator('ul.multiselect-container li')
    .filter({ hasText: label })
    .first();
  await expect(option).toBeVisible({ timeout: 5_000 });
  await option.click();
}

/**
 * Отправляет сообщение с файлом/файлами (type=6) и необязательной подписью.
 * @param filePaths абсолютные пути к файлам на диске
 * @param fileNames имена, которые должны появиться в таблице #tabFiles и в чате
 */
export async function sendFileMessage(
  page: Page,
  filePaths: string[],
  fileNames: string[],
  caption = ''
): Promise<void> {
  const modal = await openAddContentModal(page);
  // "Файл" выбран по умолчанию (optionsTypes[0].selected)
  await modal.locator('input[type="file"]').setInputFiles(filePaths);
  for (const name of fileNames) {
    await expect(
      modal.locator('table#tabFiles').getByText(name).first(),
      `Файл "${name}" должен появиться в таблице прикреплённых файлов`
    ).toBeVisible({ timeout: 15_000 });
  }
  if (caption !== '') {
    await modal.locator('#ps').fill(caption);
  }
  // сервис файлов (FILES_SERVER) периодически отвечает ошибкой -
  // в этом случае повторяем отправку
  const errRe = /Ошибка при отправке файла/;
  for (let attempt = 1; attempt <= 2; attempt++) {
    await modal.locator('button').filter({ hasText: /^Отправить$/ }).first().click();
    const hidden = await modal
      .waitFor({ state: 'hidden', timeout: 45_000 })
      .then(() => true)
      .catch(() => false);
    if (hidden) break;
    if (attempt === 2) {
      throw new Error(`Файл "${fileNames[0]}" не отправлен за 2 попытки (сервис файлов)`);
    }
    await dismissAlert(page, errRe);
    await page.waitForTimeout(2_000);
  }
  await closeModals(page);
}

/**
 * Проверяет, что в чате появилось сообщение с файлом (type=6):
 * ссылка на скачивание и имя файла.
 */
export async function expectFileMessage(
  page: Page,
  fileName: string,
  caption?: string
): Promise<void> {
  const msg = page
    .locator('.chat-message')
    .filter({ has: page.locator('a.downFileO, div.imgBlock') })
    .filter({ hasText: fileName })
    .last();
  await expect(
    msg,
    `Ожидалось сообщение с файлом "${fileName}"`
  ).toBeVisible({ timeout: 30_000 });
  if (caption) {
    await expect(msg).toContainText(caption, { timeout: 5_000 });
  }
}

/**
 * Записывает и отправляет медиасообщение: аудио (type=3) или видео (type=2).
 * Требует запуска браузера с --use-fake-device-for-media-stream.
 */
export async function sendMediaRecordMessage(
  page: Page,
  kind: 'audio' | 'video'
): Promise<void> {
  const recTitle = (kind === 'audio')
    ? 'Записать аудиосообщение'
    : 'Записать видеосообщение';
  const recBtn = svgIcon(page, recTitle).first();
  await expect(recBtn).toBeVisible({ timeout: 10_000 });
  await recBtn.click();

  const recBlock = page.locator('div.recordBlock').first();
  await expect(
    recBlock,
    'Блок записи должен появиться после получения медиапотока'
  ).toBeVisible({ timeout: 30_000 });

  // stopRecord() трактует остановку быстрее 1 секунды как отмену записи
  await page.waitForTimeout(3_000);

  const sendRec = svgIcon(recBlock, 'Отправить').first();
  await expect(sendRec).toBeVisible({ timeout: 5_000 });
  await sendRec.click();

  await expect(recBlock).toBeHidden({ timeout: 120_000 });
}

/**
 * Проверяет, что в чате появилось аудиосообщение (type=3).
 */
export async function expectAudioMessage(page: Page): Promise<void> {
  await expect(
    page.locator('.chat-message audio').last(),
    'Ожидалось аудиосообщение (элемент <audio>) в чате'
  ).toBeVisible({ timeout: 30_000 });
}

/**
 * Проверяет, что в чате появилось видеосообщение (type=2).
 */
export async function expectVideoMessage(page: Page): Promise<void> {
  await expect(
    page.locator('.chat-message video').last(),
    'Ожидалось видеосообщение (элемент <video>) в чате'
  ).toBeVisible({ timeout: 30_000 });
}

/**
 * Отправляет точку на карте (type=7).
 * Внешняя карта Яндекс.Карт не загружается автоматически без нажатия кнопки «Загрузить карту с Яндекса»,
 * поэтому отправка координат работает автономно при разрешённой геолокации.
 */
export async function sendPlaceMessage(page: Page, caption: string): Promise<void> {
  const modal = await openAddContentModal(page);
  await selectContentType(page, modal, /Местоположение/);
  const mapRoot = modal.locator('div.yandexMapRoot').first();
  await expect(mapRoot).toBeVisible({ timeout: 30_000 });
  // Дожидаемся заполнения координат из геолокации (появляется кнопка показа внешней карты)
  await expect(
    mapRoot.getByRole('button', { name: 'Загрузить карту с Яндекса' })
  ).toBeVisible({ timeout: 15_000 });
  if (caption !== '') {
    await modal.locator('#ps').fill(caption);
  }
  await modal.locator('button').filter({ hasText: /^Отправить$/ }).first().click();
  await expect(modal).toBeHidden({ timeout: 60_000 });
  await closeModals(page);
}

// ═══════════════════════════════════════════════════════════════════════════
// Группы/каналы: окно редактирования, участники и администраторы
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Открывает окно редактирования группы/канала (groupeEditStage1) из шапки чата.
 */
export async function openGroupEditStage1(page: Page, groupName: string): Promise<Locator> {
  await openChatWithGroup(page, groupName);
  const chatHeaderName = page
    .locator('.chat-app header .chatControls .name')
    .filter({ hasText: groupName })
    .first();
  await expect(chatHeaderName).toBeVisible({ timeout: 10_000 });
  await chatHeaderName.click();
  const editModal = page.locator('.groupeEditStage1.modal.show').first();
  await expect(editModal).toBeVisible({ timeout: 10_000 });
  return editModal;
}

/**
 * Открывает список участников (groupeEditStage2) группы/канала.
 */
export async function openGroupMembersList(page: Page, groupName: string): Promise<Locator> {
  const editModal = await openGroupEditStage1(page, groupName);
  const membersBtn = editModal.locator('button').filter({ hasText: /^Участники$/ }).first();
  await expect(membersBtn).toBeVisible({ timeout: 5_000 });
  await membersBtn.click();
  const stage2 = page.locator('.groupeEditStage2.modal.show').first();
  await expect(stage2).toBeVisible({ timeout: 10_000 });
  await expect(stage2).toContainText(/^Участники/mi, { timeout: 5_000 });
  return stage2;
}

/**
 * Открывает список администраторов (groupeEditStage2) группы/канала.
 */
export async function openGroupAdminsList(page: Page, groupName: string): Promise<Locator> {
  const editModal = await openGroupEditStage1(page, groupName);
  const adminsBtn = editModal.locator('button').filter({ hasText: /^Администраторы$/ }).first();
  await expect(adminsBtn).toBeVisible({ timeout: 5_000 });
  await adminsBtn.click();
  const stage2 = page.locator('.groupeEditStage2.modal.show').first();
  await expect(stage2).toBeVisible({ timeout: 10_000 });
  await expect(stage2).toContainText(/Администраторы/, { timeout: 5_000 });
  return stage2;
}

/**
 * Приглашает пользователя стать администратором группы/канала
 * (chatGroupAdminsAdd -> chatBroadcastGroupAdminAgreement).
 * Пользователь должен быть в контактах у текущего пользователя.
 */
export async function addAdminToGroup(
  page: Page,
  groupName: string,
  userFio: string
): Promise<void> {
  const stage2 = await openGroupAdminsList(page, groupName);

  const addBtn = stage2.locator('li.tableSQLaddRow').first();
  await expect(addBtn).toBeVisible({ timeout: 10_000 });
  await addBtn.click();

  // для администраторов Stage3 открывается без вкладок — сразу список контактов
  const stage3 = page.locator('.groupeEditStage3.modal.show').first();
  await expect(stage3).toBeVisible({ timeout: 10_000 });
  await expect(stage3).toContainText(/Добавление администраторов/, { timeout: 5_000 });

  const userRow = stage3.locator('table tbody tr').filter({ hasText: userFio }).first();
  await expect(
    userRow,
    `Контакт "${userFio}" должен быть доступен для приглашения в администраторы`
  ).toBeVisible({ timeout: 15_000 });
  await userRow.click(); // clickToSelect: true

  const submitBtn = stage3.locator('button').filter({ hasText: /^Добавить$/ }).first();
  await expect(submitBtn).toBeVisible({ timeout: 5_000 });
  await submitBtn.click();

  const alert = page
    .locator('div.modal.show')
    .filter({ hasText: /Приглашени.*успешно/i })
    .first();
  await expect(alert).toBeVisible({ timeout: 20_000 });
  await closeModals(page);
}

/**
 * Удаляет пользователя из списка администраторов или участников
 * (chatGroupAdminsDel / chatGroupMembersDel). Подтверждения нет — удаление мгновенное.
 */
async function removeUserFromStage2(
  stage2: Locator,
  userFio: string
): Promise<void> {
  const userRow = stage2.locator('table tbody tr').filter({ hasText: userFio }).first();
  await expect(userRow).toBeVisible({ timeout: 15_000 });
  await userRow.click(); // clickToSelect: true

  const delBtn = stage2.locator('li.tableSQLdeleteRow').first();
  await expect(delBtn).toBeVisible({ timeout: 10_000 });
  await delBtn.click();
}

/**
 * Админ исключает участника из группы/канала (chatGroupMembersDel).
 */
export async function removeMemberFromGroup(
  page: Page,
  groupName: string,
  userFio: string
): Promise<void> {
  const stage2 = await openGroupMembersList(page, groupName);
  await removeUserFromStage2(stage2, userFio);
  await expect(stage2).toBeVisible({ timeout: 5_000 });
  await closeModals(page);
}

/**
 * Админ снимает полномочия администратора (chatGroupAdminsDel).
 */
export async function removeAdminFromGroup(
  page: Page,
  groupName: string,
  userFio: string
): Promise<void> {
  const stage2 = await openGroupAdminsList(page, groupName);
  await removeUserFromStage2(stage2, userFio);
  await expect(stage2).toBeVisible({ timeout: 5_000 });
  await closeModals(page);
}

/**
 * Обрабатывает модалку "Подтверждение стать администратором"
 * (chatGroupAdminAgreement: 1 - принять, 2 - отказать, 3/4/5 - заблокировать).
 */
export async function handleAdminInvitation(
  page: Page,
  action: 'accept' | 'reject' | 'blockUserAndGroup' | 'blockUser' | 'blockGroup'
): Promise<void> {
  const invModal = page
    .locator('.modal.show')
    .filter({ hasText: /Подтверждение стать администратором/i })
    .first();
  await expect(invModal).toBeVisible({ timeout: 30_000 });
  await expect(invModal).toContainText(/хочет сделать Вас администратором группы/i, {
    timeout: 5_000,
  });

  if (action === 'accept') {
    await invModal.locator('button').filter({ hasText: /^Принять$/ }).first().click();
  } else if (action === 'reject') {
    await invModal.locator('button').filter({ hasText: /^Отказать$/ }).first().click();
  } else {
    const dropdownToggle = invModal
      .locator('button.dropdown-toggle')
      .filter({ hasText: /Заблокировать/ })
      .first();
    await dropdownToggle.click();
    let itemText = '';
    if (action === 'blockUserAndGroup') itemText = 'Пользователя и группу';
    else if (action === 'blockUser') itemText = 'Пользователя';
    else itemText = 'Группу';
    const dropdownItem = page
      .locator('.show.dropdown.btn-group a.dropdown-item')
      .filter({ hasText: itemText })
      .first();
    await expect(dropdownItem).toBeVisible({ timeout: 5_000 });
    await dropdownItem.click();
  }
  await expect(invModal).toBeHidden({ timeout: 20_000 });
  await closeModals(page);
}

/**
 * Проверяет, что в списке администраторов группы есть/нет указанного пользователя.
 */
export async function expectUserInGroupAdmins(
  page: Page,
  groupName: string,
  userFio: string,
  shouldExist: boolean
): Promise<void> {
  const stage2 = await openGroupAdminsList(page, groupName);
  const userRow = stage2.locator('table tbody tr').filter({ hasText: userFio }).first();
  if (shouldExist) {
    await expect(userRow).toBeVisible({ timeout: 15_000 });
  } else {
    await expect(userRow).toBeHidden({ timeout: 5_000 });
  }
  await closeModals(page);
}

// ═══════════════════════════════════════════════════════════════════════════
// Заявка на вступление по ссылке: решение админа (chatGroupMemberAdminAgreement)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Админ отклоняет (или блокирует) заявку на вступление прямо из сообщения в чате.
 * agree=4 -> "Отказать", agree=5 -> "Заблочить".
 *
 * ВАЖНО: после ответа перерисовка строки типа 12 (stage 4/5) роняет фронтенд
 * (cacheUsers[row.txt] уже не содержит заявителя, удалённого из группы),
 * поэтому здесь выполняется только клик, а результат проверяется по БД
 * и по broadcast у заявителя; страницу админа после этого нужно оживлять.
 */
export async function rejectJoinRequestInGroupChat(
  page: Page,
  userFio: string,
  action: 'reject' | 'block'
): Promise<void> {
  const msg = page
    .locator('.chat-message')
    .filter({ hasText: 'Заявка на вступление от пользователя' })
    .filter({ hasText: userFio })
    .last();
  await expect(msg).toBeVisible({ timeout: 30_000 });

  const btnText = (action === 'reject') ? /^Отказать$/i : /^Заблочить$/i;
  const btn = msg.locator('button').filter({ hasText: btnText }).first();
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await btn.click();
  // даём запросу дойти до бэкенда и разослать broadcast
  await page.waitForTimeout(2_000);
}

// ═══════════════════════════════════════════════════════════════════════════
// Удаление контакта/группы/канала из сайдбара
// (chatContactDel / chatGroupMembersDel)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Выбирает строку в контактах и нажимает "Удалить/Покинуть", подтверждая действие.
 * @param rowText      текст строки контакта/группы в сайдбаре
 * @param confirmText  ожидаемый текст ConfirmPlus, например /удалить контакт "ФИО"/
 */
export async function deleteRowFromContacts(
  page: Page,
  rowText: string,
  confirmText: RegExp
): Promise<void> {
  await goToContacts(page);
  const row = page
    .locator('table#aside-contacts tbody tr')
    .filter({ hasText: rowText })
    .first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();

  const delBtn = page.locator('li#aside-contacts.tableSQLdeleteRow').first();
  await expect(
    delBtn,
    'Кнопка удаления должна стать доступной после выбора строки контакта'
  ).toBeVisible({ timeout: 10_000 });
  await delBtn.click();

  const confirm = page.locator('.modal.show').filter({ hasText: confirmText }).first();
  await expect(confirm).toBeVisible({ timeout: 10_000 });
  await confirm.locator('button').filter({ hasText: /^OK$/ }).first().click();
  await expect(confirm).toBeHidden({ timeout: 15_000 });

  await expect(
    page.locator('table#aside-contacts tbody tr').filter({ hasText: rowText }).first()
  ).toBeHidden({ timeout: 25_000 });
}

/**
 * Удаляет личный контакт (chatContactDel, chat_groups_type=1).
 */
export async function deleteContact(page: Page, contactFio: string): Promise<void> {
  await deleteRowFromContacts(
    page,
    contactFio,
    new RegExp(`удалить контакт "${contactFio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'i')
  );
}

/**
 * Отменяет свою заявку на добавление в контакты
 * (chatContactDel для группы типа 1 со статусом 2).
 */
export async function cancelContactRequest(page: Page, contactFio: string): Promise<void> {
  await deleteRowFromContacts(
    page,
    contactFio,
    new RegExp(`удалить контакт "${contactFio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'i')
  );
}

/**
 * Создатель удаляет свою группу/канал (chatContactDel, type 2/3).
 */
export async function deleteOwnGroup(
  page: Page,
  groupName: string,
  type: 'group' | 'channel' = 'group'
): Promise<void> {
  const typeStr = (type === 'group') ? 'группу' : 'канал';
  await deleteRowFromContacts(
    page,
    groupName,
    new RegExp(`удалить ${typeStr} "${groupName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'i')
  );
}

/**
 * Поиск контакта по логину с учётом ограничения бэкенда:
 * "В рамках одного пользователя допускается поиск контактов не чаще 1 раза в 3 секунды".
 * При получении такого алерта закрывает его, выжидает и повторяет поиск.
 */
export async function searchContactByLoginThrottled(page: Page, login: string): Promise<void> {
  const rateLimitRe = /не чаще 1 раза в/i;
  const notFoundRe = /Не найдено|Ничего не найдено/i;
  const modal = page
    .locator('.modal.show')
    .filter({ has: page.locator('input#inputLogin') })
    .first();
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await modal.locator('input#inputLogin').first().fill(login);

  const resultBlock = modal.locator('.container-fluid').filter({ hasText: login }).first();
  const notFoundBlock = page.locator('.modal.show').filter({ hasText: notFoundRe }).first();
  const rateLimitBlock = page.locator('.modal.show').filter({ hasText: rateLimitRe }).first();

  const classify = async (): Promise<string> => {
    if (await rateLimitBlock.isVisible().catch(() => false)) return 'rate';
    if (await notFoundBlock.isVisible().catch(() => false)) return 'notfound';
    if (await resultBlock.isVisible().catch(() => false)) return 'found';
    return '';
  };

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await modal.locator('button').filter({ hasText: /Найти/i }).first().click();

    await expect
      .poll(classify, {
        message: `Поиск контакта "${login}": ждём результат, "Ничего не найдено" или алерт об ограничении частоты`,
        timeout: 15_000,
      })
      .not.toBe('');

    const state = await classify();
    if (state === 'rate') {
      await dismissAlert(page, rateLimitRe);
      if (attempt === maxAttempts) {
        throw new Error(
          `Поиск контакта "${login}" не выполнен: ${maxAttempts} ответа об ограничении частоты`
        );
      }
      await page.waitForTimeout(3_500);
      continue;
    }
    if (state === 'notfound') {
      await dismissAlert(page, notFoundRe);
      await expect(notFoundBlock).toBeHidden({ timeout: 5_000 });
    }
    return;
  }
}
/**
 * Пользователь находит публичную группу/канал через поиск (по наименованию в URL)
 * и нажимает "Добавить" (chatGroupMembersAdd с самим собой).
 * Публичный канал сразу становится активным, группа ждёт подтверждения админа.
 */
export async function joinGroupBySearch(
  page: Page,
  groupName: string,
  groupSysname: string,
  type: 'group' | 'channel' = 'group'
): Promise<void> {
  const rateLimitRe = /не чаще 1 раза в/i;
  const notFoundRe = /Ничего не найдено/i;
  await goToContacts(page);
  const addButton = page
    .locator('.react-bootstrap-table li#aside-contacts.li_cons.li_cons_top.tableSQLaddRow')
    .first();
  await expect(addButton).toBeVisible({ timeout: 10_000 });
  await addButton.click();
  const searchModal = page.locator('.modal.show').filter({ hasText: /Поиск/i }).first();
  await expect(searchModal).toBeVisible({ timeout: 10_000 });
  await searchModal
    .getByRole('tab', { name: type === 'group' ? 'Группы' : 'Каналы' })
    .first()
    .click();
  const activePane = searchModal.locator('.tab-pane.active');
  await expect(activePane).toBeVisible({ timeout: 5_000 });
  // второе поле вкладки — наименование в URL (sysname); ищем по нему, т.к. оно латиницей
  await activePane.locator('input').nth(1).fill(groupSysname);

  const foundItem = activePane.locator('.container-fluid').filter({ hasText: groupName }).first();
  const rateLimitAlert = page.locator('.modal.show').filter({ hasText: rateLimitRe }).first();
  const notFoundAlert = page.locator('.modal.show').filter({ hasText: notFoundRe }).first();
  const classify = async (): Promise<string> => {
    if (await rateLimitAlert.isVisible().catch(() => false)) return 'rate';
    if (await notFoundAlert.isVisible().catch(() => false)) return 'notfound';
    if (await foundItem.isVisible().catch(() => false)) return 'found';
    return '';
  };

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await activePane.locator('button').filter({ hasText: /^Найти$/ }).first().click();
    await expect
      .poll(classify, {
        message: `Поиск "${groupSysname}": ждём результат, "Ничего не найдено" или ограничение частоты`,
        timeout: 15_000,
      })
      .not.toBe('');
    const state = await classify();
    if (state === 'found') break;
    if (state === 'notfound') {
      throw new Error(`Публичная ${type === 'group' ? 'группа' : 'канал'} "${groupName}" не найдена поиском`);
    }
    await dismissAlert(page, rateLimitRe);
    if (attempt === maxAttempts) {
      throw new Error(`Поиск "${groupSysname}" не выполнен: ${maxAttempts} ответа об ограничении частоты`);
    }
    await page.waitForTimeout(3_500);
  }

  const joinBtn = activePane.locator('button').filter({ hasText: /^Добавить$/ }).first();
  await expect(joinBtn).toBeVisible({ timeout: 5_000 });
  await joinBtn.click();
  await expect(searchModal).toBeHidden({ timeout: 10_000 });
  await closeModals(page);
  await expect(
    page.locator('table#aside-contacts tbody tr').filter({ hasText: groupName }).first()
  ).toBeVisible({ timeout: 10_000 });
}

/**
 * Пользователь переходит по ссылке публичного канала и вступает в него сразу,
 * без заявки администратору (кнопка "Вступить в канал").
 */
export async function joinPublicChannelByInviteLink(
  page: Page,
  link: string,
  channelName: string
): Promise<void> {
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  const joinButton = page.locator('.modal.show button').filter({ hasText: /^Вступить в канал$/ }).first();
  await expect(joinButton).toBeVisible({ timeout: 25_000 });
  await joinButton.click();
  await expect(joinButton).toBeHidden({ timeout: 10_000 });
  await closeModals(page);
  // после вступления фронт сразу открывает чат канала, а список контактов скрыт
  await goToContacts(page);
  const row = page.locator('table#aside-contacts tbody tr').filter({ hasText: channelName }).first();
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).not.toContainText(/на подтверждении/i);
}

/**
 * Открывает чат канала у обычного участника (не админа):
 * поля ввода нет, поэтому ждём заголовок чата с наименованием канала.
 */
export async function openChannelAsReader(page: Page, channelName: string): Promise<void> {
  await goToContacts(page);
  const row = page.locator('table#aside-contacts tbody tr').filter({ hasText: channelName }).first();
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.click();
  await closeModals(page);
  await expect(
    page.locator('.chat-app header .chatControls .name').filter({ hasText: channelName }).first()
  ).toBeVisible({ timeout: 15_000 });
}

// ---------- настройка "Получать уведомления" (GroupUserSettings в Aside.jsx, chat_groups_user_settings.pwa_push) ----------

export type PwaPushKind = 'пользователя' | 'группы' | 'канала';

/**
 * Чекбокс "Получать уведомления" в окне информации о контакте или просмотра группы/канала
 * (title: "Включить/выключить показ уведомлений от <kind>").
 */
export function pwaPushCheckbox(modal: Locator, kind: PwaPushKind): Locator {
  return modal.locator(`input[type="checkbox"][title="Включить/выключить показ уведомлений от ${kind}"]`).first();
}

/**
 * Открывает из шапки текущего чата окно с настройкой уведомлений: контакт - "Информация о контакте",
 * группа/канал - окно просмотра (groupeEditStage1). Чат должен быть уже открыт.
 */
export async function openChatInfoFromHeader(page: Page, name: string, isGroup: boolean): Promise<Locator> {
  const headerName = page
    .locator('.chat-app header .chatControls .name')
    .filter({ hasText: name })
    .first();
  await expect(headerName).toBeVisible({ timeout: 10_000 });
  await headerName.click();
  const modal = (isGroup)
    ? page.locator('.groupeEditStage1.modal.show').first()
    : page.locator('.modal.show').filter({ hasText: /Информация о контакте/ }).filter({ hasText: name }).last();
  await expect(modal, `Должно открыться окно с информацией о "${name}"`).toBeVisible({ timeout: 10_000 });
  return modal;
}

/**
 * Включает/выключает "Получать уведомления" в открытом окне. Чекбокс управляемый: отметка меняется
 * только после успешного ответа chat.setGroupUserSetting, поэтому click() и ожидание состояния (не uncheck()).
 */
export async function setPwaPushInModal(modal: Locator, kind: PwaPushKind, on: boolean): Promise<void> {
  const checkbox = pwaPushCheckbox(modal, kind);
  await expect(checkbox).toBeVisible({ timeout: 10_000 });
  if ((await checkbox.isChecked()) !== on) {
    await checkbox.click();
  }
  if (on) {
    await expect(checkbox, 'Уведомления должны стать включены').toBeChecked({ timeout: 10_000 });
  }
  else {
    await expect(checkbox, 'Уведомления должны стать выключены').not.toBeChecked({ timeout: 10_000 });
  }
}
