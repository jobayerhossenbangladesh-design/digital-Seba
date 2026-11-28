import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AppSettings,
  AppState,
  Language,
  Order,
  OrderAttachment,
  OrderFieldEntry,
  OrderStatus,
  PersistenceMode,
  RechargeMethod,
  RechargeRequest,
  ServiceItem,
  User,
  WalletTransaction,
} from '../types';
import { INITIAL_APP_STATE, normalizeWhatsappNumber } from '../data/seedData';

export interface ActionResult {
  ok: boolean;
  message: string;
  orderId?: string;
  code?: string;
}

interface AppContextValue {
  state: AppState;
  language: Language;
  currentUser: User | null;
  isAdminUnlocked: boolean;
  adminClaimRequired: boolean;
  persistenceMode: PersistenceMode;
  isLoadingBootstrap: boolean;
  bootstrapError: boolean;
  isSyncing: boolean;
  retryBootstrap: () => Promise<void>;
  // Language
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  // Auth
  login: (whatsapp: string, password: string) => Promise<ActionResult>;
  register: (
    name: string,
    whatsapp: string,
    password: string,
    agreedToPolicy: boolean
  ) => Promise<ActionResult>;
  logout: () => Promise<void>;
  refreshUserState: () => Promise<void>;
  // Admin Auth
  claimAdminPin: (pin: string) => Promise<ActionResult>;
  unlockAdmin: (pin: string) => Promise<ActionResult>;
  lockAdmin: () => Promise<void>;
  refreshAdminState: (forceProbe?: boolean) => Promise<boolean>;
  // User Actions
  submitRecharge: (payload: {
    method: RechargeMethod;
    amount: number;
    senderNumber: string;
    trxId: string;
  }) => Promise<ActionResult>;
  placeOrder: (payload: {
    service: ServiceItem;
    selectedOptionLabel?: string;
    totalPrice: number;
    entries: OrderFieldEntry[];
    attachments: OrderAttachment[];
  }) => Promise<ActionResult>;
  // Admin Actions
  approveRecharge: (rechargeId: string) => Promise<ActionResult>;
  rejectRecharge: (
    rechargeId: string,
    reason?: string
  ) => Promise<ActionResult>;
  updateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    adminNote?: string
  ) => Promise<ActionResult>;
  updateOrderNote: (
    orderId: string,
    adminNote: string
  ) => Promise<ActionResult>;
  addService: (
    payload: Omit<ServiceItem, 'id' | 'orderNumber'>
  ) => Promise<ActionResult>;
  updateService: (updated: ServiceItem) => Promise<ActionResult>;
  deleteService: (serviceId: string) => Promise<ActionResult>;
  toggleServiceActive: (serviceId: string) => Promise<ActionResult>;
  adjustUserBalance: (
    userId: string,
    delta: number,
    note: string
  ) => Promise<ActionResult>;
  deleteUser: (userId: string) => Promise<ActionResult>;
  updateSettings: (settings: AppSettings) => Promise<ActionResult>;
  resetDemoData: () => Promise<ActionResult>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

async function apiJson<T>(
  url: string,
  options?: RequestInit & { token?: string; timeoutMs?: number }
): Promise<{ status: number; data: T | null }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (options?.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      credentials: 'include',
      headers,
      signal: options?.signal || controller.signal,
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as T) : null;
    return { status: res.status, data: parsed };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<AppState>(INITIAL_APP_STATE);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [adminClaimRequired, setAdminClaimRequired] = useState<boolean>(false);
  const [persistenceMode, setPersistenceMode] =
    useState<PersistenceMode>('supabase');
  const [isLoadingBootstrap, setIsLoadingBootstrap] = useState<boolean>(true);
  const [bootstrapError, setBootstrapError] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Tokens held strictly in React memory (never persisted in localStorage/sessionStorage);
  // HttpOnly session cookies also back sessions seamlessly across page refreshes.
  const userTokenRef = useRef<string>('');
  const adminTokenRef = useRef<string>('');
  const isUserSessionRef = useRef<boolean>(false);
  const isAdminSessionRef = useRef<boolean>(false);
  const servicesRef = useRef<ServiceItem[]>(INITIAL_APP_STATE.services);
  const currentUserIdRef = useRef<string | null>(null);
  const balanceRef = useRef<number>(0);

  const language = state.language;
  const isEn = language === 'en';
  const currentUser = useMemo(
    () => state.users.find((u) => u.id === state.currentUserId) || null,
    [state.users, state.currentUserId]
  );

  useEffect(() => {
    servicesRef.current = state.services;
    currentUserIdRef.current = state.currentUserId;
    balanceRef.current = currentUser?.balance ?? 0;
  }, [state.services, state.currentUserId, currentUser]);

  const loadBootstrap = useCallback(async (forceProbe = false) => {
    const url = forceProbe ? '/api/bootstrap?probe=1' : '/api/bootstrap';
    const { status, data } = await apiJson<{
      services?: ServiceItem[];
      settings?: AppSettings;
      adminClaimRequired?: boolean;
      persistenceMode?: PersistenceMode;
      userState?: {
        user: User;
        orders: Order[];
        recharges: RechargeRequest[];
        transactions: WalletTransaction[];
      } | null;
      isAdminUnlocked?: boolean;
      adminState?: {
        users: User[];
        orders: Order[];
        recharges: RechargeRequest[];
        transactions: WalletTransaction[];
        services: ServiceItem[];
        settings: AppSettings;
        persistenceMode: PersistenceMode;
      } | null;
    }>(url);

    if (status === 0 || !data) {
      setBootstrapError(true);
      setIsLoadingBootstrap(false);
      return;
    }

    setBootstrapError(false);
    setAdminClaimRequired(Boolean(data.adminClaimRequired));
    if (data.persistenceMode) {
      setPersistenceMode(data.persistenceMode);
    }

    const restoredAdmin = Boolean(data.isAdminUnlocked && data.adminState);
    isAdminSessionRef.current = restoredAdmin;
    setIsAdminUnlocked(restoredAdmin);

    const restoredUser = Boolean(data.userState?.user);
    isUserSessionRef.current = restoredUser;

    setState((prev) => {
      const nextServices =
        restoredAdmin && data.adminState?.services?.length
          ? data.adminState.services
          : Array.isArray(data.services) && data.services.length > 0
          ? data.services
          : prev.services;

      const nextSettings =
        restoredAdmin && data.adminState?.settings
          ? { ...prev.settings, ...data.adminState.settings }
          : data.settings
          ? { ...prev.settings, ...data.settings }
          : prev.settings;

      if (restoredAdmin && data.adminState) {
        return {
          ...prev,
          services: nextServices,
          settings: nextSettings,
          adminClaimRequired: Boolean(data.adminClaimRequired),
          persistenceMode:
            data.adminState.persistenceMode ||
            data.persistenceMode ||
            prev.persistenceMode,
          currentUserId: restoredUser ? data.userState!.user.id : prev.currentUserId,
          users: data.adminState.users || [],
          orders: data.adminState.orders || [],
          recharges: data.adminState.recharges || [],
          transactions: data.adminState.transactions || [],
        };
      }

      if (restoredUser && data.userState) {
        return {
          ...prev,
          services: nextServices,
          settings: nextSettings,
          adminClaimRequired: Boolean(data.adminClaimRequired),
          persistenceMode: data.persistenceMode || prev.persistenceMode,
          currentUserId: data.userState.user.id,
          users: [data.userState.user],
          orders: data.userState.orders || [],
          recharges: data.userState.recharges || [],
          transactions: data.userState.transactions || [],
        };
      }

      return {
        ...prev,
        services: nextServices,
        settings: nextSettings,
        adminClaimRequired: Boolean(data.adminClaimRequired),
        persistenceMode: data.persistenceMode || prev.persistenceMode,
      };
    });

    setIsLoadingBootstrap(false);
  }, []);

  useEffect(() => {
    void loadBootstrap(false);
  }, [loadBootstrap]);

  const retryBootstrap = useCallback(async () => {
    setIsSyncing(true);
    try {
      await loadBootstrap(true);
    } finally {
      setIsSyncing(false);
    }
  }, [loadBootstrap]);

  const refreshUserState = useCallback(async () => {
    if (!userTokenRef.current && !isUserSessionRef.current) return;
    const { status, data } = await apiJson<{
      ok?: boolean;
      user?: User;
      orders?: Order[];
      recharges?: RechargeRequest[];
      transactions?: WalletTransaction[];
    }>('/api/me', { token: userTokenRef.current || undefined });

    if (status === 401 || !data?.ok || !data.user) {
      if (status === 401) {
        userTokenRef.current = '';
        isUserSessionRef.current = false;
        setState((prev) => ({
          ...prev,
          currentUserId: null,
          orders: isAdminSessionRef.current ? prev.orders : [],
          recharges: isAdminSessionRef.current ? prev.recharges : [],
          transactions: isAdminSessionRef.current ? prev.transactions : [],
        }));
      }
      return;
    }

    isUserSessionRef.current = true;
    const me = data.user;
    setState((prev) => ({
      ...prev,
      currentUserId: me.id,
      users: isAdminSessionRef.current
        ? prev.users.some((u) => u.id === me.id)
          ? prev.users.map((u) => (u.id === me.id ? me : u))
          : [me, ...prev.users]
        : [me],
      orders: isAdminSessionRef.current ? prev.orders : data.orders || [],
      recharges: isAdminSessionRef.current ? prev.recharges : data.recharges || [],
      transactions: isAdminSessionRef.current
        ? prev.transactions
        : data.transactions || [],
    }));
  }, []);

  const refreshAdminState = useCallback(
    async (forceProbe = false): Promise<boolean> => {
      if (!adminTokenRef.current && !isAdminSessionRef.current) return false;
      setIsSyncing(true);
      try {
        if (forceProbe) {
          await loadBootstrap(true);
        }
        const { status, data } = await apiJson<{
          ok?: boolean;
          users?: User[];
          orders?: Order[];
          recharges?: RechargeRequest[];
          transactions?: WalletTransaction[];
          services?: ServiceItem[];
          settings?: AppSettings;
          persistenceMode?: PersistenceMode;
        }>('/api/admin/state', { token: adminTokenRef.current || undefined });

        if (status === 401 || !data?.ok) {
          if (status === 401) {
            adminTokenRef.current = '';
            isAdminSessionRef.current = false;
            setIsAdminUnlocked(false);
          }
          return false;
        }

        isAdminSessionRef.current = true;
        if (data.persistenceMode) {
          setPersistenceMode(data.persistenceMode);
        }

        setState((prev) => ({
          ...prev,
          users: data.users || [],
          orders: data.orders || [],
          recharges: data.recharges || [],
          transactions: data.transactions || [],
          services: data.services || prev.services,
          settings: data.settings
            ? { ...prev.settings, ...data.settings }
            : prev.settings,
          persistenceMode: data.persistenceMode || prev.persistenceMode,
        }));
        return true;
      } finally {
        setIsSyncing(false);
      }
    },
    [loadBootstrap]
  );

  const setLanguage = useCallback((lang: Language) => {
    setState((prev) => ({ ...prev, language: lang }));
  }, []);

  const toggleLanguage = useCallback(() => {
    setState((prev) => ({
      ...prev,
      language: prev.language === 'bn' ? 'en' : 'bn',
    }));
  }, []);

  const login = useCallback(
    async (whatsapp: string, password: string): Promise<ActionResult> => {
      if (!whatsapp.trim() || !password) {
        return {
          ok: false,
          message: isEn
            ? 'Please enter WhatsApp number and password.'
            : 'অনুগ্রহ করে WhatsApp নাম্বার এবং পাসওয়ার্ড দিন।',
        };
      }

      const { data } = await apiJson<{
        ok?: boolean;
        code?: string;
        token?: string;
        user?: User;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ whatsapp: whatsapp.trim(), password }),
      });

      if (!data?.ok || !data.token || !data.user) {
        if (data?.code === 'RATE_LIMITED') {
          return {
            ok: false,
            message: isEn
              ? 'Too many attempts. Please wait a minute and try again.'
              : 'অনেকবার ভুল চেষ্টা হয়েছে। অনুগ্রহ করে ১ মিনিট পর আবার চেষ্টা করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Invalid WhatsApp number or password. Please try again.'
            : 'WhatsApp নাম্বার অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার চেষ্টা করুন।',
        };
      }

      userTokenRef.current = data.token;
      isUserSessionRef.current = true;
      setState((prev) => ({
        ...prev,
        currentUserId: data.user!.id,
        users: isAdminSessionRef.current
          ? prev.users.some((u) => u.id === data.user!.id)
            ? prev.users.map((u) => (u.id === data.user!.id ? data.user! : u))
            : [data.user!, ...prev.users]
          : [data.user!],
      }));
      await refreshUserState();

      return {
        ok: true,
        message: isEn
          ? `Welcome, ${data.user.name}! Signed in successfully.`
          : `স্বাগতম, ${data.user.name}! সফলভাবে লগইন হয়েছে।`,
      };
    },
    [isEn, refreshUserState]
  );

  const register = useCallback(
    async (
      name: string,
      whatsapp: string,
      password: string,
      agreedToPolicy: boolean
    ): Promise<ActionResult> => {
      const cleanName = name.trim();
      const normalizedWa = normalizeWhatsappNumber(whatsapp.trim());

      if (!agreedToPolicy) {
        return {
          ok: false,
          message: isEn
            ? 'Please agree to Digital Sheba policies to continue.'
            : 'রেজিস্ট্রেশন করতে ডিজিটাল সেবার নীতিমালার সাথে একমত হতে হবে।',
        };
      }
      if (!cleanName || !normalizedWa || !password) {
        return {
          ok: false,
          message: isEn
            ? 'Please fill out all required fields.'
            : 'অনুগ্রহ করে সকল তথ্য পূরণ করুন।',
        };
      }
      if (normalizedWa.length < 11) {
        return {
          ok: false,
          message: isEn
            ? 'Enter a valid WhatsApp number (e.g. 8801868132145).'
            : 'সঠিক WhatsApp নাম্বার প্রদান করুন (যেমন: 8801868132145)।',
        };
      }
      if (password.length < 6) {
        return {
          ok: false,
          message: isEn
            ? 'Password must be at least 6 characters.'
            : 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
        };
      }

      const { data } = await apiJson<{
        ok?: boolean;
        code?: string;
        token?: string;
        user?: User;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          whatsapp: normalizedWa,
          password,
          agreedToPolicy,
        }),
      });

      if (!data?.ok || !data.token || !data.user) {
        if (data?.code === 'MOBILE_EXISTS') {
          return {
            ok: false,
            message: isEn
              ? 'An account with this WhatsApp number already exists.'
              : 'এই WhatsApp নাম্বার দিয়ে ইতোমধ্যে অ্যাকাউন্ট খোলা রয়েছে। লগইন করুন।',
          };
        }
        if (data?.code === 'RATE_LIMITED') {
          return {
            ok: false,
            message: isEn
              ? 'Too many attempts. Please try again shortly.'
              : 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Registration failed. Please verify your details.'
            : 'রেজিস্ট্রেশন সম্পন্ন হয়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।',
        };
      }

      userTokenRef.current = data.token;
      isUserSessionRef.current = true;
      setState((prev) => ({
        ...prev,
        currentUserId: data.user!.id,
        users: isAdminSessionRef.current
          ? [data.user!, ...prev.users]
          : [data.user!],
        orders: isAdminSessionRef.current ? prev.orders : [],
        recharges: isAdminSessionRef.current ? prev.recharges : [],
        transactions: isAdminSessionRef.current ? prev.transactions : [],
      }));

      return {
        ok: true,
        message: isEn
          ? 'Congratulations! Your account has been created.'
          : 'অভিনন্দন! আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে।',
      };
    },
    [isEn]
  );

  const logout = useCallback(async () => {
    const token = userTokenRef.current;
    userTokenRef.current = '';
    isUserSessionRef.current = false;
    await apiJson('/api/auth/logout', {
      method: 'POST',
      token: token || undefined,
    });
    setState((prev) => ({
      ...prev,
      currentUserId: null,
      users: isAdminSessionRef.current ? prev.users : [],
      orders: isAdminSessionRef.current ? prev.orders : [],
      recharges: isAdminSessionRef.current ? prev.recharges : [],
      transactions: isAdminSessionRef.current ? prev.transactions : [],
    }));
  }, []);

  const claimAdminPin = useCallback(
    async (pin: string): Promise<ActionResult> => {
      const cleanPin = pin.trim();
      if (cleanPin.length < 4) {
        return {
          ok: false,
          message: isEn
            ? 'Admin PIN must be at least 4 characters.'
            : 'অ্যাডমিন পিন কমপক্ষে ৪ অক্ষরের হতে হবে।',
        };
      }

      const { data } = await apiJson<{
        ok?: boolean;
        code?: string;
        token?: string;
      }>('/api/admin/claim', {
        method: 'POST',
        body: JSON.stringify({ pin: cleanPin }),
      });

      if (!data?.ok || !data.token) {
        if (data?.code === 'ALREADY_CLAIMED') {
          setAdminClaimRequired(false);
          return {
            ok: false,
            code: 'ALREADY_CLAIMED',
            message: isEn
              ? 'Admin PIN is already configured. Please enter your PIN.'
              : 'অ্যাডমিন পিন ইতোমধ্যে সেট করা আছে। আপনার পিন দিয়ে প্রবেশ করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Could not set Admin PIN. Please try again.'
            : 'অ্যাডমিন পিন সেট করা যায়নি। আবার চেষ্টা করুন।',
        };
      }

      adminTokenRef.current = data.token;
      isAdminSessionRef.current = true;
      setAdminClaimRequired(false);
      setIsAdminUnlocked(true);
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? 'Admin PIN configured and panel unlocked.'
          : 'অ্যাডমিন পিন সেট হয়েছে এবং প্যানেল আনলক হয়েছে।',
      };
    },
    [isEn, refreshAdminState]
  );

  const unlockAdmin = useCallback(
    async (pin: string): Promise<ActionResult> => {
      const { data } = await apiJson<{
        ok?: boolean;
        code?: string;
        token?: string;
      }>('/api/admin/unlock', {
        method: 'POST',
        body: JSON.stringify({ pin: pin.trim() }),
      });

      if (!data?.ok || !data.token) {
        if (data?.code === 'CLAIM_REQUIRED') {
          setAdminClaimRequired(true);
          return {
            ok: false,
            code: 'CLAIM_REQUIRED',
            message: isEn
              ? 'First-time setup: please set your Admin PIN.'
              : 'প্রথমবার ব্যবহারের জন্য অনুগ্রহ করে নতুন অ্যাডমিন পিন সেট করুন।',
          };
        }
        if (data?.code === 'RATE_LIMITED') {
          return {
            ok: false,
            message: isEn
              ? 'Too many PIN attempts. Please wait a minute.'
              : 'অনেকবার ভুল পিন চেষ্টা হয়েছে। ১ মিনিট পর আবার চেষ্টা করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Incorrect Admin PIN! Please enter the valid PIN.'
            : 'ভুল অ্যাডমিন পিন! অনুগ্রহ করে সঠিক পিন দিন।',
        };
      }

      adminTokenRef.current = data.token;
      isAdminSessionRef.current = true;
      setIsAdminUnlocked(true);
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? 'Admin panel unlocked.'
          : 'অ্যাডমিন প্যানেল আনলক হয়েছে।',
      };
    },
    [isEn, refreshAdminState]
  );

  const lockAdmin = useCallback(async () => {
    const token = adminTokenRef.current;
    adminTokenRef.current = '';
    isAdminSessionRef.current = false;
    setIsAdminUnlocked(false);
    await apiJson('/api/admin/logout', {
      method: 'POST',
      token: token || undefined,
    });
    if (userTokenRef.current || isUserSessionRef.current) {
      await refreshUserState();
    } else {
      setState((prev) => ({
        ...prev,
        users: [],
        orders: [],
        recharges: [],
        transactions: [],
      }));
    }
  }, [refreshUserState]);

  const submitRecharge = useCallback(
    async (payload: {
      method: RechargeMethod;
      amount: number;
      senderNumber: string;
      trxId: string;
    }): Promise<ActionResult> => {
      if (!currentUserIdRef.current) {
        return {
          ok: false,
          message: isEn
            ? 'Please log in before requesting a recharge.'
            : 'রিচার্জ করার আগে অনুগ্রহ করে লগইন করুন।',
        };
      }
      if (!payload.amount || payload.amount < 10) {
        return {
          ok: false,
          message: isEn
            ? 'Minimum recharge amount is 10 BDT.'
            : 'ন্যূনতম ১০ টাকা রিচার্জ করতে হবে।',
        };
      }
      if (!payload.senderNumber.trim() || !payload.trxId.trim()) {
        return {
          ok: false,
          message: isEn
            ? 'Please provide valid Sender Number and TrxID.'
            : 'প্রেরকের নম্বর এবং ট্রানজেকশন আইডি (TrxID) সঠিকভাবে লিখুন।',
        };
      }

      const { data } = await apiJson<{ ok?: boolean; code?: string; id?: string }>(
        '/api/recharges',
        {
          method: 'POST',
          token: userTokenRef.current || undefined,
          body: JSON.stringify(payload),
        }
      );

      if (!data?.ok) {
        if (data?.code === 'DUPLICATE_TRX') {
          return {
            ok: false,
            message: isEn
              ? 'This Transaction ID (TrxID) has already been submitted.'
              : 'এই ট্রানজেকশন আইডি (TrxID) ইতোমধ্যে ব্যবহার করা হয়েছে। সঠিক নতুন TrxID দিন।',
          };
        }
        if (data?.code === 'UNAUTHORIZED') {
          await refreshUserState();
          return {
            ok: false,
            message: isEn
              ? 'Session expired. Please sign in again.'
              : 'সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Could not submit recharge request. Check your inputs.'
            : 'রিচার্জ রিকোয়েস্ট জমা হয়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।',
        };
      }

      await refreshUserState();
      if (isAdminSessionRef.current) await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? 'Recharge request submitted. Admin will verify and credit your wallet.'
          : 'আপনার রিচার্জ রিকোয়েস্ট জমা হয়েছে। অ্যাডমিন যাচাই করে ব্যালেন্স যুক্ত করবেন।',
      };
    },
    [isEn, refreshUserState, refreshAdminState]
  );

  const placeOrder = useCallback(
    async (payload: {
      service: ServiceItem;
      selectedOptionLabel?: string;
      totalPrice: number;
      entries: OrderFieldEntry[];
      attachments: OrderAttachment[];
    }): Promise<ActionResult> => {
      if (!currentUserIdRef.current) {
        return {
          ok: false,
          message: isEn
            ? 'Please log in first to place an order.'
            : 'অর্ডার করতে অনুগ্রহ করে প্রথমে লগইন করুন।',
        };
      }

      const { data } = await apiJson<{
        ok?: boolean;
        code?: string;
        orderId?: string;
        totalPrice?: number;
        needed?: number;
        available?: number;
      }>('/api/orders', {
        method: 'POST',
        token: userTokenRef.current || undefined,
        body: JSON.stringify({
          serviceId: payload.service.id,
          selectedOptionLabel: payload.selectedOptionLabel,
          entries: payload.entries,
          attachments: payload.attachments,
        }),
      });

      if (!data?.ok) {
        if (data?.code === 'INSUFFICIENT_BALANCE') {
          const needed = data.needed ?? payload.totalPrice;
          const avail = data.available ?? balanceRef.current;
          return {
            ok: false,
            message: isEn
              ? `Insufficient balance. Needed ${needed}৳, available ${avail}৳.`
              : `আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই। প্রয়োজন ${needed}৳, বর্তমান ব্যালেন্স ${avail}৳।`,
          };
        }
        if (data?.code === 'UNAUTHORIZED') {
          await refreshUserState();
          return {
            ok: false,
            message: isEn
              ? 'Session expired. Please sign in again.'
              : 'সেশন শেষ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Order could not be placed. Please try again.'
            : 'অর্ডার জমা দেওয়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
        };
      }

      await refreshUserState();
      if (isAdminSessionRef.current) await refreshAdminState();
      const paid = data.totalPrice ?? payload.totalPrice;
      return {
        ok: true,
        orderId: data.orderId,
        message: isEn
          ? `Order (${data.orderId}) submitted and ${paid}৳ deducted from wallet.`
          : `অর্ডার (${data.orderId}) সফলভাবে জমা হয়েছে এবং ${paid}৳ ওয়ালেট থেকে কাটা হয়েছে।`,
      };
    },
    [isEn, refreshUserState, refreshAdminState]
  );

  const handleAdminAuthError = useCallback(
    (status: number, code?: string) => {
      if (status === 401 || code === 'UNAUTHORIZED') {
        adminTokenRef.current = '';
        isAdminSessionRef.current = false;
        setIsAdminUnlocked(false);
        return true;
      }
      return false;
    },
    []
  );

  const approveRecharge = useCallback(
    async (rechargeId: string): Promise<ActionResult> => {
      const { status, data } = await apiJson<{
        ok?: boolean;
        code?: string;
        userName?: string;
        amount?: number;
      }>(`/api/admin/recharges/${encodeURIComponent(rechargeId)}/approve`, {
        method: 'POST',
        token: adminTokenRef.current || undefined,
      });
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return {
          ok: false,
          message:
            data?.code === 'ALREADY_PROCESSED'
              ? 'এই রিকোয়েস্টটি ইতোমধ্যে প্রসেস করা হয়েছে।'
              : 'রিকোয়েস্ট অনুমোদন করা যায়নি।',
        };
      }
      await refreshAdminState();
      if (isUserSessionRef.current) await refreshUserState();
      return {
        ok: true,
        message: `${data.userName || 'ইউজার'}-এর ওয়ালেটে ${data.amount || 0}৳ সফলভাবে যোগ করা হয়েছে।`,
      };
    },
    [handleAdminAuthError, refreshAdminState, refreshUserState]
  );

  const rejectRecharge = useCallback(
    async (rechargeId: string, reason?: string): Promise<ActionResult> => {
      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        `/api/admin/recharges/${encodeURIComponent(rechargeId)}/reject`,
        {
          method: 'POST',
          token: adminTokenRef.current || undefined,
          body: JSON.stringify({ reason }),
        }
      );
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return { ok: false, message: 'রিচার্জ রিকোয়েস্ট বাতিল করা যায়নি।' };
      }
      await refreshAdminState();
      if (isUserSessionRef.current) await refreshUserState();
      return { ok: true, message: 'রিচার্জ রিকোয়েস্টটি বাতিল করা হয়েছে।' };
    },
    [handleAdminAuthError, refreshAdminState, refreshUserState]
  );

  const updateOrderStatus = useCallback(
    async (
      orderId: string,
      status: OrderStatus,
      adminNote?: string
    ): Promise<ActionResult> => {
      const { status: httpStatus, data } = await apiJson<{
        ok?: boolean;
        code?: string;
        refunded?: boolean;
        amount?: number;
      }>(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PATCH',
        token: adminTokenRef.current || undefined,
        body: JSON.stringify({ status, adminNote }),
      });
      if (!data?.ok) {
        if (handleAdminAuthError(httpStatus, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        if (data?.code === 'ALREADY_CANCELLED') {
          return {
            ok: false,
            message: 'বাতিল ও রিফান্ড হওয়া অর্ডারের স্ট্যাটাস আর পরিবর্তন করা যাবে না।',
          };
        }
        return { ok: false, message: 'অর্ডার আপডেট করা যায়নি।' };
      }
      await refreshAdminState();
      if (isUserSessionRef.current) await refreshUserState();
      return {
        ok: true,
        message: data.refunded
          ? `অর্ডার বাতিল হয়েছে এবং ${data.amount || 0}৳ ইউজারের ওয়ালেটে রিফান্ড হয়েছে।`
          : `অর্ডার স্ট্যাটাস "${status}" হিসেবে আপডেট করা হয়েছে।`,
      };
    },
    [handleAdminAuthError, refreshAdminState, refreshUserState]
  );

  const updateOrderNote = useCallback(
    async (orderId: string, adminNote: string): Promise<ActionResult> => {
      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        `/api/admin/orders/${encodeURIComponent(orderId)}/note`,
        {
          method: 'PATCH',
          token: adminTokenRef.current || undefined,
          body: JSON.stringify({ adminNote }),
        }
      );
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return { ok: false, message: 'নোট সংরক্ষণ করা যায়নি।' };
      }
      await refreshAdminState();
      if (isUserSessionRef.current) await refreshUserState();
      return { ok: true, message: 'ডেলিভারি নোট সংরক্ষণ করা হয়েছে।' };
    },
    [handleAdminAuthError, refreshAdminState, refreshUserState]
  );

  const addService = useCallback(
    async (
      payload: Omit<ServiceItem, 'id' | 'orderNumber'>
    ): Promise<ActionResult> => {
      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        '/api/admin/services',
        {
          method: 'POST',
          token: adminTokenRef.current || undefined,
          body: JSON.stringify(payload),
        }
      );
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return {
          ok: false,
          message: isEn ? 'Failed to add service.' : 'সেবা যুক্ত করা যায়নি।',
        };
      }
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? `"${payload.title}" added successfully.`
          : `"${payload.title}" নতুন সেবা হিসেবে যুক্ত হয়েছে।`,
      };
    },
    [handleAdminAuthError, isEn, refreshAdminState]
  );

  const updateService = useCallback(
    async (updated: ServiceItem): Promise<ActionResult> => {
      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        `/api/admin/services/${encodeURIComponent(updated.id)}`,
        {
          method: 'PUT',
          token: adminTokenRef.current || undefined,
          body: JSON.stringify(updated),
        }
      );
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return {
          ok: false,
          message: isEn
            ? 'Failed to update service.'
            : 'সার্ভিস আপডেট করা যায়নি।',
        };
      }
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? `"${updated.title}" updated successfully.`
          : `"${updated.title}" সার্ভিস আপডেট হয়েছে।`,
      };
    },
    [handleAdminAuthError, isEn, refreshAdminState]
  );

  const deleteService = useCallback(
    async (serviceId: string): Promise<ActionResult> => {
      const target = servicesRef.current.find((s) => s.id === serviceId);
      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        `/api/admin/services/${encodeURIComponent(serviceId)}`,
        {
          method: 'DELETE',
          token: adminTokenRef.current || undefined,
        }
      );
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return {
          ok: false,
          message: isEn ? 'Failed to delete service.' : 'সেবা মুছে ফেলা যায়নি।',
        };
      }
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? `"${target?.title || 'Service'}" deleted.`
          : `"${target?.title || 'সেবা'}" মুছে ফেলা হয়েছে।`,
      };
    },
    [handleAdminAuthError, isEn, refreshAdminState]
  );

  const toggleServiceActive = useCallback(
    async (serviceId: string): Promise<ActionResult> => {
      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        `/api/admin/services/${encodeURIComponent(serviceId)}/toggle`,
        {
          method: 'POST',
          token: adminTokenRef.current || undefined,
        }
      );
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return { ok: false, message: 'স্ট্যাটাস পরিবর্তন করা যায়নি।' };
      }
      await refreshAdminState();
      return { ok: true, message: 'সার্ভিস স্ট্যাটাস আপডেট হয়েছে।' };
    },
    [handleAdminAuthError, refreshAdminState]
  );

  const adjustUserBalance = useCallback(
    async (
      userId: string,
      delta: number,
      note: string
    ): Promise<ActionResult> => {
      if (delta === 0 || Number.isNaN(delta)) {
        return { ok: false, message: 'সঠিক টাকার পরিমাণ লিখুন।' };
      }
      const { status, data } = await apiJson<{
        ok?: boolean;
        code?: string;
        userName?: string;
        balance?: number;
      }>(`/api/admin/users/${encodeURIComponent(userId)}/balance`, {
        method: 'POST',
        token: adminTokenRef.current || undefined,
        body: JSON.stringify({ delta, note }),
      });
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        if (data?.code === 'NEGATIVE_BALANCE') {
          return {
            ok: false,
            message: 'ব্যালেন্স ০ টাকার নিচে নামানো যাবে না।',
          };
        }
        return { ok: false, message: 'ব্যালেন্স আপডেট করা যায়নি।' };
      }
      await refreshAdminState();
      if (isUserSessionRef.current) await refreshUserState();
      return {
        ok: true,
        message: `${data.userName || 'ইউজার'}-এর ব্যালেন্স আপডেট করে ${data.balance ?? 0}৳ করা হয়েছে।`,
      };
    },
    [handleAdminAuthError, refreshAdminState, refreshUserState]
  );

  const deleteUser = useCallback(
    async (userId: string): Promise<ActionResult> => {
      const { status, data } = await apiJson<{
        ok?: boolean;
        code?: string;
        userName?: string;
      }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        token: adminTokenRef.current || undefined,
      });
      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return {
          ok: false,
          message: isEn ? 'User not found.' : 'ইউজার পাওয়া যায়নি।',
        };
      }
      if (currentUserIdRef.current === userId) {
        userTokenRef.current = '';
        isUserSessionRef.current = false;
        setState((prev) => ({ ...prev, currentUserId: null }));
      }
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? `User "${data.userName || ''}" permanently removed.`
          : `"${data.userName || ''}" অ্যাকাউন্ট স্থায়ীভাবে মুছে ফেলা হয়েছে।`,
      };
    },
    [handleAdminAuthError, isEn, refreshAdminState]
  );

  const updateSettings = useCallback(
    async (settings: AppSettings): Promise<ActionResult> => {
      if (!settings.rechargeNumber.trim() || !settings.adminWhatsapp.trim()) {
        return {
          ok: false,
          message: 'রিচার্জ ও হোয়াটসঅ্যাপ নম্বর খালি রাখা যাবে না।',
        };
      }
      if (
        settings.adminPin &&
        settings.adminPin.trim().length > 0 &&
        settings.adminPin.trim().length < 4
      ) {
        return {
          ok: false,
          message: 'অ্যাডমিন পিন কমপক্ষে ৪ ডিজিটের হতে হবে।',
        };
      }

      const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
        '/api/admin/settings',
        {
          method: 'PUT',
          token: adminTokenRef.current || undefined,
          body: JSON.stringify(settings),
        }
      );

      if (!data?.ok) {
        if (handleAdminAuthError(status, data?.code)) {
          return {
            ok: false,
            message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
          };
        }
        return {
          ok: false,
          message: 'সেটিংস সংরক্ষণ করা যায়নি।',
        };
      }
      await refreshAdminState();
      return {
        ok: true,
        message: isEn
          ? 'App settings saved successfully.'
          : 'অ্যাপ সেটিংস ও কন্টেন্ট সফলভাবে সংরক্ষণ করা হয়েছে।',
      };
    },
    [handleAdminAuthError, isEn, refreshAdminState]
  );

  const resetDemoData = useCallback(async (): Promise<ActionResult> => {
    const { status, data } = await apiJson<{ ok?: boolean; code?: string }>(
      '/api/admin/reset',
      {
        method: 'POST',
        token: adminTokenRef.current || undefined,
      }
    );
    if (!data?.ok) {
      if (handleAdminAuthError(status, data?.code)) {
        return {
          ok: false,
          message: 'অ্যাডমিন সেশন শেষ হয়েছে। পুনরায় পিন দিয়ে আনলক করুন।',
        };
      }
      return {
        ok: false,
        message: 'ডেটা রিসেট করা যায়নি।',
      };
    }
    await refreshAdminState();
    return {
      ok: true,
      message: isEn
        ? 'Catalog & default settings restored.'
        : 'সার্ভিস তালিকা ও ডিফল্ট সেটিংস পুনরুদ্ধার হয়েছে।',
    };
  }, [handleAdminAuthError, isEn, refreshAdminState]);

  const contextValue = useMemo<AppContextValue>(
    () => ({
      state,
      language,
      currentUser,
      isAdminUnlocked,
      adminClaimRequired,
      persistenceMode,
      isLoadingBootstrap,
      bootstrapError,
      isSyncing,
      retryBootstrap,
      setLanguage,
      toggleLanguage,
      login,
      register,
      logout,
      refreshUserState,
      claimAdminPin,
      unlockAdmin,
      lockAdmin,
      refreshAdminState,
      submitRecharge,
      placeOrder,
      approveRecharge,
      rejectRecharge,
      updateOrderStatus,
      updateOrderNote,
      addService,
      updateService,
      deleteService,
      toggleServiceActive,
      adjustUserBalance,
      deleteUser,
      updateSettings,
      resetDemoData,
    }),
    [
      state,
      language,
      currentUser,
      isAdminUnlocked,
      adminClaimRequired,
      persistenceMode,
      isLoadingBootstrap,
      bootstrapError,
      isSyncing,
      retryBootstrap,
      setLanguage,
      toggleLanguage,
      login,
      register,
      logout,
      refreshUserState,
      claimAdminPin,
      unlockAdmin,
      lockAdmin,
      refreshAdminState,
      submitRecharge,
      placeOrder,
      approveRecharge,
      rejectRecharge,
      updateOrderStatus,
      updateOrderNote,
      addService,
      updateService,
      deleteService,
      toggleServiceActive,
      adjustUserBalance,
      deleteUser,
      updateSettings,
      resetDemoData,
    ]
  );

  return (
    <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
