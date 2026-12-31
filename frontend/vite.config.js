import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readFileSync } from 'node:fs';

// Docker передаёт публичные настройки через окружение, локальный Vite читает configs.json.
const configFile=new URL('../configs.json',import.meta.url);
const config=(existsSync(configFile))?JSON.parse(readFileSync(configFile,'utf8')):{};
const personalUseNotice=process.env.VITE_PERSONAL_USE_NOTICE ?? config.projects?.find(project=>project.frontend)?.frontend.env?.VITE_PERSONAL_USE_NOTICE;
const contacts=(process.env.FLOW_RA_PUBLIC_CONTACTS)?JSON.parse(process.env.FLOW_RA_PUBLIC_CONTACTS):config;
const contactLinks=[
    {label:'Telegram',href:contacts.contactTelegram?.trim()},
    {label:'VK',href:contacts.contactVk?.trim()}
].filter(({href})=>/^https?:\/\//i.test(href));
const email=contacts.contactEmail?.trim().replace(/^mailto:/i,'');
if (email) contactLinks.push({label:'Email',href:'mailto:'+email});

const pwaManifest={
    name: 'Flow-Ra',
    short_name: 'FRa',
    lang: 'ru',
    description: 'Мессенджер нового поколения',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#090f29',
    background_color: '#090f29',
    icons: [
        {
            src: 'web-app-manifest-192x192.png',
            sizes: '192x192',
            type: 'image/png',
        },
        {
            src: 'web-app-manifest-512x512.png',
            sizes: '512x512',
            type: 'image/png',
        },
    ],
};

// В dev-режиме devOptions у VitePWA выключен (чтобы не конфликтовать с public/sw.js и swUpdate.js),
// поэтому отдаём тот же /manifest.webmanifest отдельным dev-плагином без дублирования регистрации SW.
const devPwaManifestPlugin=()=>({
    name: 'flow-ra-dev-pwa-manifest',
    apply: 'serve',
    configureServer(server) {
        server.middlewares.use((req,res,next)=>{
            const urlPath=(req.url || '').split('?')[0];
            if ((urlPath==='/manifest.webmanifest') && ((req.method==='GET') || (req.method==='HEAD'))) {
                const body=JSON.stringify(pwaManifest);
                res.statusCode=200;
                res.setHeader('Content-Type','application/manifest+json; charset=utf-8');
                res.setHeader('Cache-Control','no-store');
                res.end((req.method==='HEAD')?'':body);
                return;
            }
            next();
        });
    },
    transformIndexHtml() {
        return [{
            tag: 'link',
            attrs: {rel:'manifest',href:'/manifest.webmanifest'},
            injectTo: 'head'
        }];
    }
});

export default defineConfig({
    plugins: [
        react(),
        devPwaManifestPlugin(),
        VitePWA({
            strategies: 'injectManifest',  // Явно указываем стратегию
            registerType: 'prompt',        // обновление SW по подтверждению пользователя (SKIP_WAITING)
            injectRegister: null,          // регистрация и проверка обновлений выполняются в src/index.jsx (swUpdate.js)
            includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
            injectManifest: {
                swSrc: 'public/sw.js',        // исходный кастомный файл
                swDest: 'dist/sw.js',      // куда сохранить после инъекции
                //Предварительно кэшируем оболочку PWA и статику интерфейса (без многомегабайтных книг и старых дублей)
                globPatterns: ['**/*.{js,css,html,woff2,ttf,svg,webp,png,webmanifest}'],
                globIgnores: [
                    'book*.html',
                    'illustrations/**',
                    'three/**',
                    'img/raVideoChat.png',
                    'img/raVideoChat_old*.png',
                    'img/raVideoChat_old*.webp',
                    'favicon.ico',
                    'favicon_wo.ico',
                    'космические-губы.png'
                ],
                maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
            },
            /*devOptions: {
                enabled: true
            },*/
            // Отключаем внедрение регистрирующего скрипта в index.html
            manifest: pwaManifest,
        })
    ],
    build: {
        manifest: true,
        outDir: 'dist'
    },
    define: {
        global: 'globalThis',
        'import.meta.env.VITE_PERSONAL_USE_NOTICE': JSON.stringify(String(personalUseNotice ?? 1)),
        'import.meta.env.VITE_CONTACT_LINKS': JSON.stringify(contactLinks)
    },
    server: {
        host: true,          // слушать на всех интерфейсах (0.0.0.0)
        port: 3000,
        allowedHosts: [
        'localhost',
        'nginx-dev',
        //'frontend',        // если обращаетесь напрямую
        //'.ngrok-free.app', // если используете ngrok
        // можно добавить и другие имена при необходимости
        ]
    }
});
