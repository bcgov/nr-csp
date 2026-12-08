import { type ReactNode, useState, useCallback } from 'react';

import { useHoldReleaseReload } from '@/hooks/useHoldReleaseReload';

import { type Notification, NotificationContext } from './NotificationContext';

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  // A release reload waits while a message is on screen: the app's own page change after a create, duplicate
  // or delete comes with one, and a reload would clear it before it is read.
  useHoldReleaseReload(notifications.length > 0);

  const addNotification = useCallback((n: Omit<Notification, 'id'>) => {
    setNotifications((prev) => [...prev, { ...n, id: crypto.randomUUID() }]);
  }, []);

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  return (
    <NotificationContext.Provider value={{ notifications, addNotification, removeNotification }}>
      {children}
    </NotificationContext.Provider>
  );
}
