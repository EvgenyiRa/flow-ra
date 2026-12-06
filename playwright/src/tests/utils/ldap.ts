// копия backend_l2/configs (run_pw.sh), env - тот же, что у backend_l2 в configs.json
import configs from '../../configs/configs';

// ═══════════════════════════════════════════════════════════════════════════
// Вход через корпоративный домен (LDAP). Режим определяется так же, как в backend_l2 (forApi/authLdap.js):
// LDAP_RUN=1 и заданы LDAP_URL, LDAP_DOMAIN, LDAP_URL_ATTR. В этом режиме регистрации и кода на email нет:
// пользователи тестов создаются в каталоге (вместо регистрации), вход - паролем домена.
// Создаёт их администратор каталога из LDAP_TEST_* (run_pw.sh задаёт их для тестового контроллера d-ldap,
// см. run_docker_ldap_dev.sh). Пароль через LDAP AD/Samba меняет только по защищённому соединению - LDAP_TEST_URL ldaps://
// ═══════════════════════════════════════════════════════════════════════════

/** AD: sAMAccountName пользователя - не длиннее 20 символов */
export const LDAP_MAX_LOGIN = 20;

/** Начало ответа backend_l2 на регистрацию/восстановление пароля при входе через домен (authLdap.offMessage) */
export const LDAP_OFF_MESSAGE = 'Включен вход по корпоративным учетным записям';

const isStr = (v: unknown): v is string => (typeof v === 'string') && (v.trim().length > 0);

const ldapCfg = (): any => (configs as any).ldap;

/** Вход в приложение - через домен (backend_l2 с LDAP_RUN=1 и заполненными настройками) */
export function isLdapMode(): boolean {
  const l = ldapCfg();
  return (!!l) && (l.run === true) && (isStr(l.url)) && (/^ldaps?:\/\//i.test(l.url.trim()))
    && (isStr(l.domain)) && (isStr(l.attr));
}

/** Режим с учетной записью сервиса (поиск, затем проверка пароля по DN) или без неё (bind по UPN и "Who am I?") */
export function isLdapServiceAccount(): boolean {
  const sa = ldapCfg()?.servicesAccount;
  return (isStr(sa?.login)) && (typeof sa?.pass === 'string') && (sa.pass.length > 0);
}

export function ldapDomain(): string {
  return String(ldapCfg()?.domain || '').trim();
}

export interface LdapUserData {
  login: string;
  fio: string;
  email: string;
  password: string;
}

interface LdapTestConf {
  url: string;
  adminLogin: string;
  adminPass: string;
  usersDn: string;
}

function testConf(): LdapTestConf {
  const url = process.env.LDAP_TEST_URL,
        adminLogin = process.env.LDAP_TEST_ADMIN_LOGIN,
        adminPass = process.env.LDAP_TEST_ADMIN_PASS;
  if ((!isStr(url)) || (!isStr(adminLogin)) || (!isStr(adminPass))) {
    throw new Error(
      'Вход через LDAP включен (LDAP_RUN=1), но для создания пользователей тестов не заданы LDAP_TEST_URL, ' +
      'LDAP_TEST_ADMIN_LOGIN, LDAP_TEST_ADMIN_PASS: включите тестовый каталог (configs.json ldap.run=1, ldap.forBackendL2=1) ' +
      'и перезапустите run_docker_dev.sh и run_pw.sh, либо задайте их в env backend_l2 для своего каталога'
    );
  }
  return {
    url: url.trim(),
    adminLogin: adminLogin.trim(),
    adminPass,
    usersDn: (isStr(process.env.LDAP_TEST_USERS_DN))
      ? process.env.LDAP_TEST_USERS_DN.trim()
      : `CN=Users,${String(ldapCfg()?.attr || '').trim()}`,
  };
}

// значение RDN (RFC 4514): спецсимволы - через "\"
const escapeRdn = (v: string): string =>
  v.replace(/[\\,+"<>;=]/g, (c) => `\\${c}`).replace(/^[ #]/, (c) => `\\${c}`).replace(/ $/, '\\ ');

const userDn = (login: string, conf: LdapTestConf): string => `CN=${escapeRdn(login)},${conf.usersDn}`;

/** Библиотека грузится только в режиме LDAP: ESM-сборка отдаёт классы напрямую, CommonJS через import() - в default */
async function loadLdapts(): Promise<any> {
  const mod: any = await import('ldapts');
  return (mod.Client) ? mod : mod.default;
}

function newClient(ldapts: any, conf: LdapTestConf): any {
  return new ldapts.Client({
    url: conf.url,
    connectTimeout: 5_000,
    timeout: 15_000,
    // у тестового контроллера самоподписанный сертификат; LDAP_TEST_TLS_VERIFY=1 - проверять (свой каталог)
    tlsOptions: { rejectUnauthorized: process.env.LDAP_TEST_TLS_VERIFY === '1' },
  });
}

/** Соединение администратора каталога */
async function withAdmin<T>(fn: (client: any, ldapts: any, conf: LdapTestConf) => Promise<T>): Promise<T> {
  const conf = testConf();
  const ldapts = await loadLdapts();
  const client = newClient(ldapts, conf);
  try {
    await client.bind(conf.adminLogin, conf.adminPass);
    return await fn(client, ldapts, conf);
  } finally {
    await client.unbind().catch(() => {});
  }
}

const isNoSuchObject = (err: any, ldapts: any): boolean =>
  (err instanceof ldapts.NoSuchObjectError) || (err?.code === 32);

/**
 * Пользователь каталога вместо регистрации в приложении: логин = sAMAccountName, ФИО = displayName, email = mail.
 * Запись с тем же логином (остаток упавшего прогона) пересоздаётся. disabled - учетная запись отключена (вход - "data 533")
 */
export async function ldapCreateUser(user: LdapUserData, opts: { disabled?: boolean } = {}): Promise<void> {
  if (user.login.length > LDAP_MAX_LOGIN) {
    throw new Error(`Логин "${user.login}" длиннее ${LDAP_MAX_LOGIN} символов - в AD такой sAMAccountName недопустим`);
  }
  await withAdmin(async (client, ldapts, conf) => {
    const dn = userDn(user.login, conf);
    await client.del(dn).catch((err: any) => {
      if (!isNoSuchObject(err, ldapts)) {
        throw err;
      }
    });
    const { Attribute } = ldapts;
    await client.add(dn, [
      new Attribute({ type: 'objectClass', values: ['top', 'person', 'organizationalPerson', 'user'] }),
      new Attribute({ type: 'cn', values: [user.login] }),
      new Attribute({ type: 'sAMAccountName', values: [user.login] }),
      new Attribute({ type: 'userPrincipalName', values: [`${user.login}@${ldapDomain()}`] }),
      new Attribute({ type: 'displayName', values: [user.fio] }),
      new Attribute({ type: 'mail', values: [user.email] }),
      // пароль AD: строка в кавычках в UTF-16LE
      new Attribute({ type: 'unicodePwd', values: [Buffer.from(`"${user.password}"`, 'utf16le')] }),
      // 512 - обычная учетная запись, 514 - отключённая
      new Attribute({ type: 'userAccountControl', values: [(opts.disabled) ? '514' : '512'] }),
    ]);
  });
  console.log(`[LDAP] Создан пользователь каталога ${user.login}${(opts.disabled) ? ' (отключён)' : ''}`);
}

/** Замена атрибутов пользователя каталога (например displayName, mail) */
export async function ldapModifyUser(login: string, attrs: Record<string, string>): Promise<void> {
  await withAdmin(async (client, ldapts, conf) => {
    const { Attribute, Change } = ldapts;
    await client.modify(
      userDn(login, conf),
      Object.entries(attrs).map(([type, value]) => new Change({
        operation: 'replace',
        modification: new Attribute({ type, values: [value] }),
      }))
    );
  });
}

/**
 * Ответ каталога на вход пользователя напрямую, минуя приложение (простой bind по UPN):
 * null - вход выполнен, иначе текст ошибки каталога (в AD/Samba - с кодом "data 52e/533/775...").
 * Нужен, чтобы отличать ответ домена от того, что показало приложение
 */
export async function ldapBindError(login: string, password: string): Promise<string | null> {
  const conf = testConf();
  const ldapts = await loadLdapts();
  const client = newClient(ldapts, conf);
  try {
    await client.bind(`${login}@${ldapDomain()}`, password);
    return null;
  } catch (err: any) {
    return String(err?.message || err);
  } finally {
    await client.unbind().catch(() => {});
  }
}

/** Удаление пользователя каталога (нет такого - не ошибка) */
export async function ldapDeleteUser(login: string): Promise<void> {
  await withAdmin(async (client, ldapts, conf) => {
    try {
      await client.del(userDn(login, conf));
      console.log(`[LDAP] Удалён пользователь каталога ${login}`);
    } catch (err: any) {
      if (!isNoSuchObject(err, ldapts)) {
        throw err;
      }
    }
  });
}
