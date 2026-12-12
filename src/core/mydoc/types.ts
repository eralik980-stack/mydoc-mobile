// Типы ответов существующего MyDoc REST API v1.1 (https://api.my-doc.kz/).
// Имена полей — как в документации, без переименований.

export type Envelope<T> = {
  IsSuccess: boolean;
  Error: string | null;
  Data: T | null;
  Pagination?: OffsetPagination | CursorPagination | null;
};

export type OffsetPagination = { TotalCount: number; Page: number; Limit: number; TotalPages: number };
export type CursorPagination = { Limit: number; TotalCount: number; NextCursor: string | null; HasMore: boolean };

export type Branch = { id: number; name: string; short_name: string; director: string; bin: string };

export type Patient = {
  id: number;
  branch_id: number;
  fio: string;
  is_teen: number;
  description: string | null;
  dob: string; // YYYY-MM-DD
  sex: number; // 0 — ж, 1 — м
  phone: string; // только цифры, 77001234567
  iin: string;
  resident: number;
  passport: string | null;
  address: string | null;
  flat_num: string | null;
  createdate: string;
  pac_city: string | null;
  online_access: number;
  send_notice: number;
  reg_from: number;
  last_update_time: string;
};

export type Service = {
  id: number;
  branch_id: number;
  cat_id: number;
  name: string;
  cost: string;
  duration: number; // минуты
  isonline: number;
  status: number;
  show_mydoc: number;
};

export type ServiceCategory = { id: number; branch_id: number; name: string };

export type BookingServices = {
  categories: ServiceCategory[];
  services: {
    id: number;
    cat_id: number;
    branch_id: number;
    name: string;
    cost: string;
    minCost: string;
    maxCost: string;
    duration: number;
    isonline: number;
    status: number;
    slots_count: number;
    max_window: number;
    first_date: string | null;
  }[];
};

export type BookingStaff = {
  id: number;
  fullname: string;
  position: string;
  photo: string | null;
  reviews_count: number;
  rating: number | null;
  duration: number;
  cost: string;
  sort: number;
};

export type Slot = { from: number; to: number; from_time: string; to_time: string };

export type BookingAvailability = {
  date: string;
  date_ts: number;
  master_id: number;
  service_ids: number[];
  min_duration: number;
  slots: Slot[];
  available_dates: string[];
};

/** status: 1 ожидание, 2 пришёл, 3 не пришёл, 4 подтверждён, 5 предоплата; rec_status: 1 активна, 0 удалена */
export type JournalRecord = {
  id: number;
  patient_id: number;
  dateadd: string;
  day: string;
  timefrom: string;
  timeto: string;
  send_notice: number;
  comment: string | null;
  master_id: number;
  status: number;
  rec_status: number;
  token: string;
  branch_id: number;
  last_update_time: string;
  details: { detail_id: number; service_id: number; cost: string; serv_cost: string; sal_value: string; duration: number; detail_status: number }[];
};

export type PatientSeeing = {
  id: number;
  patient_id: number;
  user_id: number;
  create_date: string;
  status: number;
  token: string;
  branch_id: number;
  last_update_time: string;
  details: { detail_id: number; group_num: number; group_name: string; data: string }[];
};

export type JournalPayment = {
  id: number;
  operation_type: 'income' | 'expense' | 'refund';
  record_id: number | null;
  master_id: number | null;
  client_id: number;
  money: string;
  comment: string | null;
  status: number;
  date: string;
  branch_id: number;
  check_id: number | null;
};

export type PaymentCheck = {
  id: number;
  number: string;
  patient_id: number;
  money: string;
  type: number; // 2 приход, 3 возврат
  time: string;
  url: string | null;
  status: number;
  branch_id: number;
};

export type User = { id: number; fullname: string; username: string };
export type Position = { id: number; name: string; description: string | null; branch_id: number };
export type UserPosition = { id: number; user_id: number; pos_id: number; branch_id: number };
export type WorkTime = { id: number; branch_id: number; day: string; doc_id: number; time_from: string; time_to: string; user_id: number; is_staff: number };

export type CreatedAppointment = {
  id: number;
  token: string;
  day: string;
  time_from: string;
  time_to: string;
  master_id: number;
  patient_id: number;
  is_new_patient: boolean;
  total_cost: number;
  duration: number;
};

export type CancelledAppointment = { id: number; status: 0; calling_res: number | null; comment: string | null; cancelled_at: string };

export type MovedAppointment = {
  id: number;
  day: string;
  time_from: string;
  time_to: string;
  master_id: number;
  patient_id: number;
  duration: number;
  total_cost: number;
  updated_at: string;
  old: { day: string; time_from: string; master_id: number };
};
