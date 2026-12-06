import React, { useState } from 'react';
import Aside from './Aside';
import Main from './Main';
import {getAuth} from './system.js';

function Layout({ setIsAuth }) {
  const [rtl, setRtl] = useState(false);
  //боковое меню скрыто крестиком (узкого режима нет) - открывается кнопкой .btn-toggle
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [image, setImage] = useState(true);
  const [toggled, setToggled] = useState(false);
  
  //информация о пользователе
  const [userInfo, setUserInfo] = useState({});
  if (Object.keys(userInfo).length === 0) {
    getAuth((result) => {
        setUserInfo(result);
    });
  }

  //крестик в шапке меню: убираем меню полностью (и закрываем выезжающее на смартфоне)
  const handleHideSidebar = () => {
    setSidebarHidden(true);
    setToggled(false);
  };
  //кнопка .btn-toggle: меню в обычном режиме (на смартфоне - выезжающим поверх)
  const handleShowSidebar = () => {
    setSidebarHidden(false);
    setToggled(window.matchMedia('(max-width: 768px)').matches);
  };

  const handleRtlChange = (checked) => {
    setRtl(checked);
  };
  const handleImageChange = (checked) => {
    setImage(checked);
  };

  const handleToggleSidebar = (value) => {
    setToggled(value);
  };

  return (
    <div className={`app ${rtl ? 'rtl' : ''} ${toggled ? 'toggled' : ''} ${sidebarHidden ? 'sidebar-hidden' : ''}`}>
      <Aside
        image={image}
        sidebarHidden={sidebarHidden}
        rtl={rtl}
        toggled={toggled}
        handleToggleSidebar={handleToggleSidebar}
        handleHideSidebar={handleHideSidebar}
        setIsAuth={setIsAuth}
        userInfo={userInfo}
      />
      <Main
        image={image}
        toggled={toggled}
        rtl={rtl}
        handleShowSidebar={handleShowSidebar}
        handleRtlChange={handleRtlChange}
        handleImageChange={handleImageChange}
        userInfo={userInfo}
      />
    </div>
  );
}

export default Layout;
