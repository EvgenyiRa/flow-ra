import { useState, useEffect } from 'react';
import Button from 'react-bootstrap/Button';
import usePwaInstallButton from './store/pwaInstallButton';
import {tx} from './i18n.js';

const PWAInstallButton = () => {
  var setDeferredPrompt = usePwaInstallButton((state) => state.setDeferredPrompt);
  var deferredPrompt = usePwaInstallButton((state) => state.deferredPrompt);
  var setIsVisible = usePwaInstallButton((state) => state.setIsVisible);
  var isVisible = usePwaInstallButton((state) => state.isVisible);

  useEffect(() => {
    const handler = (e) => {
      // Предотвращаем автоматическое отображение подсказки установки
      e.preventDefault();
      // Сохраняем событие для использования позже
      setDeferredPrompt(e);
      // Показываем кнопку
      console.log('setIsVisible(true);');
      setIsVisible(true);  
    };

    window.addEventListener('beforeinstallprompt', handler);

    // Проверяем, было ли приложение уже установлено
    //обработчик именованный - снимается при размонтировании (кнопка есть и на форме входа, и в меню)
    const handlerInstalled = () => {
      console.log('appinstalled');
      setIsVisible(false);
    };
    window.addEventListener('appinstalled', handlerInstalled);

    console.log('beforeinstallprompt');


    return () => {
      console.log('beforeinstallprompt off');
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', handlerInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    
    // Показываем подсказку установки
    deferredPrompt.prompt();
    
    // Ждём, пока пользователь примет решение
    const { outcome } = await deferredPrompt.userChoice;
    
    if (outcome === 'accepted') {
      console.log('Пользователь принял предложение установки');
      setIsVisible(false);
    }
    
    // Очищаем сохранённое событие
    setDeferredPrompt(null);
  };

  // Не показываем кнопку, если приложение уже установлено или не поддерживается
  if (!isVisible) return null;

  return (
    <Button 
      onClick={handleInstallClick}
      style={{margin:'auto auto 0 auto'}}
    >
      {tx('pwa.install')}
    </Button>
  );
};

export default PWAInstallButton;