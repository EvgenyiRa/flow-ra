import { create } from 'zustand';
export default create((set) => ({
  // Текущий выбранный чат: { id, info, type }
  currentChat: null,
  //groupId:undefined,
  menuType: 'home',    
  /*setGroupId: (groupIdIn) => set({
    groupId:groupIdIn
  }),*/
  // Установка чата при клике на контакт/группу
  setCurrentChat: (row) => set({
    currentChat: {...row}
  }),
  setMenuType: (menuType) => set({
    menuType
  }),
  // Сброс (например, при выходе или переходе на "Видеочат")
  clearCurrentChat: () => set({ currentChat: null }),
}));;