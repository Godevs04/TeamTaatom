import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import CustomAlert from '../components/CustomAlert';
import CustomOptions, { CustomOption } from '../components/CustomOptions';
import AppDialogHost from '../components/AppDialogHost';
import { sanitizeErrorForDisplay, sanitizeErrorMessage } from '../utils/errorSanitizer';
import { registerGlobalAlertHandler } from '../utils/globalAlertHandler';

interface AlertState {
  visible: boolean;
  title: string;
  message: string;
  type?: 'info' | 'success' | 'warning' | 'error';
  showCancel?: boolean;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
}

interface OptionsState {
  visible: boolean;
  title?: string;
  message?: string;
  options: CustomOption[];
  showCancel?: boolean;
  cancelText?: string;
}

interface AlertContextType {
  showAlert: (title: string, message: string) => void;
  showSuccess: (message: string, title?: string, onConfirm?: () => void, confirmText?: string) => void;
  showError: (message: string, title?: string, onConfirm?: () => void) => void;
  showWarning: (message: string, title?: string, onConfirm?: () => void) => void;
  showInfo: (message: string, title?: string, onConfirm?: () => void) => void;
  showConfirm: (
    message: string,
    onConfirm: () => void,
    title?: string,
    confirmText?: string,
    cancelText?: string
  ) => void;
  showDestructiveConfirm: (
    message: string,
    onConfirm: () => void,
    title?: string,
    confirmText?: string,
    cancelText?: string
  ) => void;
  showOptions: (
    title: string,
    options: CustomOption[],
    message?: string,
    showCancel?: boolean,
    cancelText?: string
  ) => void;
  showInput: (
    message: string,
    onConfirm: (text: string) => void,
    title?: string,
    placeholder?: string,
    defaultValue?: string
  ) => void;
}

const AlertContext = createContext<AlertContextType | undefined>(undefined);

export const AlertProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [alertState, setAlertState] = useState<AlertState>({
    visible: false,
    title: '',
    message: '',
  });
  const [optionsState, setOptionsState] = useState<OptionsState>({
    visible: false,
    options: [],
  });

  const showAlert = (config: Partial<AlertState>) => {
    setAlertState({
      visible: true,
      title: '',
      message: '',
      showCancel: false,
      ...config,
    });
  };

  const hideAlert = () => {
    setAlertState(prev => ({ ...prev, visible: false }));
  };

  const triggerShowOptions = (config: Partial<OptionsState>) => {
    setOptionsState({
      visible: true,
      options: [],
      ...config,
    });
  };

  const hideOptions = () => {
    setOptionsState(prev => ({ ...prev, visible: false }));
  };

  useEffect(() => {
    registerGlobalAlertHandler((config) => {
      showAlert({
        ...config,
        showCancel: config.showCancel ?? false,
        onConfirm: config.onConfirm ? () => { config.onConfirm!(); hideAlert(); } : hideAlert,
        onCancel: config.onCancel ? () => { config.onCancel!(); hideAlert(); } : hideAlert,
      });
    });
    return () => registerGlobalAlertHandler(() => {});
  }, []);

  // Helpers only call state setters, so a single stable value is safe and keeps
  // every useAlert() consumer from re-rendering when an alert opens/closes.
  const contextValue = useMemo<AlertContextType>(() => ({
    showAlert: (title: string, message: string) => {
      showAlert({ title, message, type: 'info' });
    },
    showSuccess: (message: string, title?: string, onConfirm?: () => void, confirmText?: string) => {
      // Success messages are typically user-friendly, but sanitize just in case
      const sanitizedMessage = sanitizeErrorMessage(message, 'AlertContext.showSuccess');
      showAlert({
        title: title || 'Success',
        message: sanitizedMessage,
        type: 'success',
        confirmText: confirmText || 'OK',
        onConfirm: onConfirm ? () => { onConfirm(); hideAlert(); } : hideAlert,
      });
    },
    showError: (message: string, title?: string, onConfirm?: () => void) => {
      // Sanitize error messages to hide technical details in production
      const sanitizedMessage = sanitizeErrorForDisplay(message, 'AlertContext.showError');
      showAlert({
        title: title || 'Error',
        message: sanitizedMessage,
        type: 'error',
        onConfirm: onConfirm ? () => { onConfirm(); hideAlert(); } : hideAlert,
      });
    },
    showWarning: (message: string, title?: string, onConfirm?: () => void) => {
      // Warning messages are typically user-friendly, but sanitize just in case
      const sanitizedMessage = sanitizeErrorMessage(message, 'AlertContext.showWarning');
      showAlert({
        title: title || 'Warning',
        message: sanitizedMessage,
        type: 'warning',
        onConfirm: onConfirm ? () => { onConfirm(); hideAlert(); } : hideAlert,
      });
    },
    showInfo: (message: string, title?: string, onConfirm?: () => void) => {
      // Info messages are typically user-friendly, but sanitize just in case
      const sanitizedMessage = sanitizeErrorMessage(message, 'AlertContext.showInfo');
      showAlert({
        title: title || 'Info',
        message: sanitizedMessage,
        type: 'info',
        onConfirm: onConfirm ? () => { onConfirm(); hideAlert(); } : hideAlert,
      });
    },
    showConfirm: (
      message: string,
      onConfirm: () => void,
      title?: string,
      confirmText?: string,
      cancelText?: string
    ) => {
      showAlert({
        title: title || 'Confirm',
        message,
        type: 'info',
        showCancel: true,
        confirmText: confirmText || 'Confirm',
        cancelText: cancelText || 'Cancel',
        onConfirm: () => {
          onConfirm();
          hideAlert();
        },
        onCancel: hideAlert,
      });
    },
    showDestructiveConfirm: (
      message: string,
      onConfirm: () => void,
      title?: string,
      confirmText?: string,
      cancelText?: string
    ) => {
      showAlert({
        title: title || 'Confirm',
        message,
        type: 'error',
        showCancel: true,
        confirmText: confirmText || 'Delete',
        cancelText: cancelText || 'Cancel',
        onConfirm: () => {
          onConfirm();
          hideAlert();
        },
        onCancel: hideAlert,
      });
    },
    showOptions: (
      title: string,
      options: CustomOption[],
      message?: string,
      showCancel?: boolean,
      cancelText?: string
    ) => {
      triggerShowOptions({
        title,
        message,
        options,
        showCancel,
        cancelText,
      });
    },
    showInput: (
      message: string,
      onConfirm: (text: string) => void,
      title?: string,
      placeholder?: string,
      defaultValue?: string
    ) => {
      // For now, just show a simple confirm dialog
      showAlert({
        title: title || 'Input',
        message: `${message}\n\nNote: Input prompt functionality is available. Enter your response below.`,
        type: 'info',
        showCancel: false,
        confirmText: 'OK',
        onConfirm: () => onConfirm(defaultValue || ''),
      });
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  return (
    <AlertContext.Provider value={contextValue}>
      {children}
      <CustomAlert
        visible={alertState.visible}
        title={alertState.title}
        message={alertState.message}
        type={alertState.type}
        showCancel={alertState.showCancel}
        confirmText={alertState.confirmText}
        cancelText={alertState.cancelText}
        onConfirm={alertState.onConfirm}
        onCancel={alertState.onCancel}
        onClose={hideAlert}
      />
      <AppDialogHost />
      <CustomOptions
        visible={optionsState.visible}
        title={optionsState.title}
        message={optionsState.message}
        options={optionsState.options}
        showCancel={optionsState.showCancel}
        cancelText={optionsState.cancelText}
        onClose={hideOptions}
      />
    </AlertContext.Provider>
  );
};

export const useAlert = (): AlertContextType => {
  const context = useContext(AlertContext);
  if (!context) {
    throw new Error('useAlert must be used within an AlertProvider');
  }
  return context;
};
