import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_SETTINGS,
  type EndemicityLevel,
  type Gender,
  type LabResult,
  type PlasmodiumType,
  type PriorityLevel,
  type PublicSettings,
  type RegionOverrideDoc,
  type RegionScope,
  type ReportStatus,
  type ScreeningReport,
  type StaffMember,
  type TravelPurpose,
} from '../types/malaria';
import { OperationType, db, emailToKey, handleFirestoreError } from './firebase';

function safeId(prefix: string): string {
  const arr = new Uint8Array(6);
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let suffix = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) suffix += chars[arr[i] % chars.length];
  } else {
    suffix = Math.random().toString(36).slice(2, 10);
  }
  return `${prefix}-${Date.now().toString(36)}-${suffix}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function fetchPublicSettings(): Promise<PublicSettings> {
  const path = 'settings/public';
  try {
    const snap = await getDoc(doc(db, 'settings', 'public'));
    if (!snap.exists()) return { ...DEFAULT_SETTINGS };
    const data = snap.data() as Partial<PublicSettings>;
    return {
      puskesmasName: data.puskesmasName || DEFAULT_SETTINGS.puskesmasName,
      address: data.address ?? DEFAULT_SETTINGS.address,
      serviceHours: data.serviceHours ?? DEFAULT_SETTINGS.serviceHours,
      whatsappNumber: data.whatsappNumber ?? DEFAULT_SETTINGS.whatsappNumber,
      hotlineNote: data.hotlineNote ?? DEFAULT_SETTINGS.hotlineNote,
      updatedByEmail: data.updatedByEmail ?? '',
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null,
    };
  } catch (error) {
    console.warn('Using default Puskesmas settings:', error);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function savePublicSettings(
  input: Omit<PublicSettings, 'updatedByEmail' | 'createdAt' | 'updatedAt'>,
  adminEmail: string,
): Promise<void> {
  const ref = doc(db, 'settings', 'public');
  const path = 'settings/public';
  try {
    const existing = await getDoc(ref);
    const sanitized = {
      puskesmasName: input.puskesmasName.trim().slice(0, 120),
      address: input.address.trim().slice(0, 300),
      serviceHours: input.serviceHours.trim().slice(0, 160),
      whatsappNumber: input.whatsappNumber.replace(/[^0-9+\-\s]/g, '').trim().slice(0, 24),
      hotlineNote: input.hotlineNote.trim().slice(0, 300),
      updatedByEmail: adminEmail.trim().toLowerCase().slice(0, 120),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, sanitized);
    } else {
      await setDoc(ref, { ...sanitized, createdAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchRegionOverrides(): Promise<RegionOverrideDoc[]> {
  const path = 'regionOverrides';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RegionOverrideDoc, 'id'>),
    }));
  } catch (error) {
    console.warn('Could not fetch regionOverrides:', error);
    return [];
  }
}

export async function upsertRegionOverride(
  regionId: string,
  input: {
    name: string;
    parentRegion: string;
    country: string;
    scope: RegionScope;
    level: Exclude<EndemicityLevel, 'tidak_diketahui'>;
    api: number;
    lat: number;
    lng: number;
    notes: string;
    source: string;
  },
  adminEmail: string,
): Promise<string> {
  const cleanId = regionId
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80) || safeId('reg');
  const ref = doc(db, 'regionOverrides', cleanId);
  const path = `regionOverrides/${cleanId}`;
  try {
    const existing = await getDoc(ref);
    const payload = {
      name: input.name.trim().slice(0, 120),
      parentRegion: input.parentRegion.trim().slice(0, 120),
      country: input.country.trim().slice(0, 100),
      scope: input.scope,
      level: input.level,
      api: Math.max(0, Math.min(5000, Number(input.api) || 0)),
      lat: Math.max(-90, Math.min(90, Number(input.lat) || 0)),
      lng: Math.max(-180, Math.min(180, Number(input.lng) || 0)),
      notes: input.notes.trim().slice(0, 400),
      source: (input.source.trim() || 'Pembaruan Admin Puskesmas').slice(0, 120),
      updatedByEmail: adminEmail.trim().toLowerCase().slice(0, 120),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRegionOverride(regionId: string): Promise<void> {
  const path = `regionOverrides/${regionId}`;
  try {
    await deleteDoc(doc(db, 'regionOverrides', regionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateReportInput {
  referenceCode: string;
  fullName: string;
  age: number;
  gender: Gender;
  phone: string;
  currentAddress: string;
  originName: string;
  originCountry: string;
  originScope: RegionScope;
  endemicityLevel: EndemicityLevel;
  apiValue: string;
  arrivalDate: string;
  stayDuration: string;
  travelPurpose: TravelPurpose;
  symptoms: string[];
  hasFever: boolean;
  previousMalaria: boolean;
  tookProphylaxis: boolean;
  additionalNotes: string;
  priority: PriorityLevel;
}

export async function submitScreeningReport(input: CreateReportInput): Promise<string> {
  const reportId = safeId('rep');
  const path = `reports/${reportId}`;
  try {
    await setDoc(doc(db, 'reports', reportId), {
      referenceCode: input.referenceCode.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24),
      fullName: input.fullName.trim().slice(0, 120),
      age: Math.max(0, Math.min(120, Math.round(Number(input.age) || 0))),
      gender: input.gender,
      phone: input.phone.replace(/[^0-9+\-\s()]/g, '').trim().slice(0, 24),
      currentAddress: input.currentAddress.trim().slice(0, 300),
      originName: input.originName.trim().slice(0, 160),
      originCountry: input.originCountry.trim().slice(0, 100),
      originScope: input.originScope,
      endemicityLevel: input.endemicityLevel,
      apiValue: input.apiValue.trim().slice(0, 40),
      arrivalDate: input.arrivalDate.replace(/[^0-9-]/g, '').slice(0, 16),
      stayDuration: input.stayDuration.trim().slice(0, 60),
      travelPurpose: input.travelPurpose,
      symptoms: input.symptoms.slice(0, 10),
      hasFever: Boolean(input.hasFever),
      previousMalaria: Boolean(input.previousMalaria),
      tookProphylaxis: Boolean(input.tookProphylaxis),
      additionalNotes: input.additionalNotes.trim().slice(0, 500),
      priority: input.priority,
      status: 'menunggu' as ReportStatus,
      scheduledDate: '',
      labResult: 'belum' as LabResult,
      plasmodiumType: 'tidak_ada' as PlasmodiumType,
      staffNotes: '',
      handledByEmail: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeReports(
  onData: (reports: ScreeningReport[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'reports';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const items: ScreeningReport[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ScreeningReport, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function updateReportFollowUp(
  reportId: string,
  updates: {
    status: ReportStatus;
    scheduledDate: string;
    labResult: LabResult;
    plasmodiumType: PlasmodiumType;
    staffNotes: string;
  },
  staffEmail: string,
): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status: updates.status,
      scheduledDate: updates.scheduledDate.replace(/[^0-9-]/g, '').slice(0, 16),
      labResult: updates.labResult,
      plasmodiumType: updates.plasmodiumType,
      staffNotes: updates.staffNotes.trim().slice(0, 600),
      handledByEmail: staffEmail.trim().toLowerCase().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteScreeningReport(reportId: string): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'reports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function checkIsRegisteredStaff(email: string): Promise<boolean> {
  const key = emailToKey(email);
  const path = `staff/${key}`;
  try {
    const snap = await getDoc(doc(db, 'staff', key));
    if (!snap.exists()) return false;
    const data = snap.data() as Partial<StaffMember>;
    return data.active === true && data.email?.toLowerCase() === email.trim().toLowerCase();
  } catch (error) {
    console.warn('Staff lookup denied or failed:', path, error);
    return false;
  }
}

export async function fetchStaffList(): Promise<StaffMember[]> {
  const path = 'staff';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StaffMember, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addStaffMember(email: string, name: string, adminEmail: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const key = emailToKey(normalized);
  const path = `staff/${key}`;
  try {
    await setDoc(doc(db, 'staff', key), {
      email: normalized.slice(0, 120),
      name: name.trim().slice(0, 120),
      role: 'petugas',
      active: true,
      addedByEmail: adminEmail.trim().toLowerCase().slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleStaffActive(staffKey: string, name: string, active: boolean): Promise<void> {
  const path = `staff/${staffKey}`;
  try {
    await updateDoc(doc(db, 'staff', staffKey), {
      name: name.trim().slice(0, 120),
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStaffMember(staffKey: string): Promise<void> {
  const path = `staff/${staffKey}`;
  try {
    await deleteDoc(doc(db, 'staff', staffKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
