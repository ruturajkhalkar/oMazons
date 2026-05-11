import { Tasks } from './../Models/Tasks';
import Service from "../../libs/Service";
import { MoreThanOrEqual, Between, Repository, Brackets } from "typeorm";
import { AppDataSource } from "../../config/database";
import Helper from "../../utils/helper";
import { Patient } from "../Models/Patient";
import { BedAvailability } from "../Models/BedAvailability";
import { Bed } from "../Models/Bed";
import { WardRoom } from "../Models/WardRoom";
import { Ward } from "../Models/Ward";
//import moment from "moment";
import moment from "moment-timezone";
import { Appointment } from "../Models/Appointment";
import { Prescription } from "../Models/Prescription";
import { Soap } from "../Models/Soap";
import { MyPatient } from "../Models/MyPatient";
import { Vital } from "../Models/Vital";
import { Address } from "../Models/Address";
import { BloodType } from "../Models/BloodType";
import { AdtRecord } from "../Models/AdtRecord";
import { PrescribedMedicine } from "../Models/PrescribedMedicine";
import { NonMedicationTask } from "../Models/NonMedicationTask";
import { DrugChart } from "../Models/DrugChart";
import { Shift } from "../Models/Shift";
import { NonMedicationTaskType } from '../Models/NonMedicationTaskType';
import { CompleteMedicine } from '../Models/CompleteMedicines';
import { Medic } from '../Models/Medic';
import { AdtTask } from '../Models/AdtTask';
import { MedicationStatusList } from '../Models/MedicationStatusList';
import { MedicClinicLocation } from '../Models/LocationsMedicsMap';
import { User } from '../Models/User';
import { Settings } from '../Models/Setting';
import RedisProxy from './RedisProxy';
import { GlobalSettings } from '../Models/GlobalSetting';



type adtRecord = {
    id: number;
    patient_id: number;
    admitted_at: string | Date;
    ward_id: number;
    ward_name: string;
    bid: number;
    bed_name: string;
};

type SoapEntity = {
    id: number;
    patient_id: number;
    admission_status: string; // "ADMITTED"
    state: string;            // "open"
    created_at: string | Date;
};

interface ShiftDef {
    start: string; // "HH:mm:ss" or "HH:mm"
    end: string;   // "HH:mm:ss" or "HH:mm"
}

type ShiftRow = {

    start_time: string;        // "09:00", "17:00:00", "5:00 PM", etc.
    end_time: string;          // same formats
    health_clinic_id: number;
    location_id: number;
};

interface MedicinePrescription {
    how_many: number;
    no_of_days: number;
    qty: number;
    duration_unit: string;
}

//type SlotDTO = { start_time: string; end_time: string; is_current: boolean };
export const TZ = "Asia/Kolkata";

type SlotDTO = {
    start_time: string;       // machine UTC
    end_time: string;
    // start_display: string;    // UI readable
    // end_display: string;
    dis_time: string,
    is_current: boolean;
}
export function parseDbTimeToHM(dbTime: string) {
    const [h, m] = dbTime.split(":").map(Number);
    return { h, m };
}

export function formatShiftTime(m: moment.Moment): string {
    return m.format("YYYY-MM-DD[T]HH:mm:ss");
}

export function buildDailyWindows(dayIST: moment.Moment, defs: ShiftDef[]) {
    const dayStart = dayIST.clone().startOf("day");
    return defs.map(def => {
        const sHM = parseDbTimeToHM(def.start);
        const eHM = parseDbTimeToHM(def.end);

        const start = dayStart.clone().hour(sHM.h).minute(sHM.m).second(0).millisecond(0);
        let end = dayStart.clone().hour(eHM.h).minute(eHM.m).second(0).millisecond(0);
        if (!end.isAfter(start)) end.add(1, "day"); // overnight
        return { start, end };
    })
}

// Human-readable (12hr with AM/PM)
export function formatShiftDisplay(m: moment.Moment): string {
    return m.clone().tz(TZ).format("DD-MMM-YYYY hh:mm A");
}

function toIsoUtc(m: moment.Moment) {
    return m.clone().tz("UTC").toISOString();
}

// helper: get last shift end for a given day (using your defs + buildDailyWindows)
function getLastShiftEndForDay(day: moment.Moment, defs: ShiftDef[]): moment.Moment {
    const wins = buildDailyWindows(day.clone().startOf("day"), defs);
    if (!wins.length) {
        // Fallback to 23:59 if no shift definitions exist for that day
        return day.clone().hour(23).minute(59).second(0).millisecond(0);
    }
    // windows are already in chronological order; take the last window's end
    return wins[wins.length - 1].end.clone();
}




export class PatientService extends Service {
    private AppointmentRepository: Repository<Appointment>;
    private PatientRepository: Repository<Patient>;
    private MyPatientRepository: Repository<MyPatient>;
    private VitalRepository: Repository<Vital>;
    private TasksRepository: Repository<Tasks>;
    private PrescribedMedicineRepo: Repository<PrescribedMedicine>;
    private NonMedicationTaskRepo: Repository<NonMedicationTask>;
    private DrugChartRepo: Repository<DrugChart>;
    private SoapRepository: Repository<Soap>;
    private PrescriptionRepo: Repository<Prescription>
    private NonMedicationTaskTypeRepo: Repository<NonMedicationTaskType>
    private completeMedicinesRepo: Repository<CompleteMedicine>
    private medicRepo: Repository<Medic>
    private ShiftRepository: { find: (args: any) => Promise<ShiftRow[]> }
    private AdtRecordRepository: Repository<AdtRecord>;
    private AstTaskRepo: Repository<AdtTask>;
    private MedicationStatusListrepo: Repository<MedicationStatusList>;
    private MedicClinicLocationRepo: Repository<MedicClinicLocation>;
    private UserRepo: Repository<User>;
    private SettingsRepo: Repository<Settings>
    private redisProxy: RedisProxy
    private env: any
    private GlobalSettingsRepo: Repository<GlobalSettings>





    constructor() {
        super();
        this.redisProxy = new RedisProxy();
        this.GlobalSettingsRepo = AppDataSource.getRepository(GlobalSettings);
        this.AppointmentRepository = AppDataSource.getRepository(Appointment);
        this.PatientRepository = AppDataSource.getRepository(Patient);
        this.MyPatientRepository = AppDataSource.getRepository(MyPatient);
        this.VitalRepository = AppDataSource.getRepository(Vital);
        this.TasksRepository = AppDataSource.getRepository(Tasks);
        this.PrescribedMedicineRepo = AppDataSource.getRepository(PrescribedMedicine);
        this.NonMedicationTaskRepo = AppDataSource.getRepository(NonMedicationTask)
        this.DrugChartRepo = AppDataSource.getRepository(DrugChart)
        this.ShiftRepository = AppDataSource.getRepository(Shift)
        this.PrescriptionRepo = AppDataSource.getRepository(Prescription)
        this.NonMedicationTaskTypeRepo = AppDataSource.getRepository(NonMedicationTaskType)
        this.SoapRepository = AppDataSource.getRepository(Soap)
        this.completeMedicinesRepo = AppDataSource.getRepository(CompleteMedicine)
        this.medicRepo = AppDataSource.getRepository(Medic)
        this.AdtRecordRepository = AppDataSource.getRepository(AdtRecord);
        this.AstTaskRepo = AppDataSource.getRepository(AdtTask);
        this.MedicationStatusListrepo = AppDataSource.getRepository(MedicationStatusList);
        this.MedicClinicLocationRepo = AppDataSource.getRepository(MedicClinicLocation)
        this.UserRepo = AppDataSource.getRepository(User)
        this.SettingsRepo = AppDataSource.getRepository(Settings)
        this.env = process.env.REDIS_EXPIRY_NEVER

    }

    async getPatientsWithDrugsAndTasksAtLocation(locationId: number) {
        try {
            /*const admittedPatients = await this.AppointmentRepository.createQueryBuilder('a')
                .innerJoin(Soap, 's', 's.appointment_id = a.id')
                .leftJoin(Prescription, 'p', 'p.soap_id = s.id')
                .select(['a.id as appointment_id', 's.id as soap_id', 'p.id as prescription_id'])
                .addSelect(['a.patient_id as patient_id', 'a.patient_first_name as patient_first_name', 'a.patient_last_name as patient_last_name', 'a.patient_gender as patient_gender', 'a.patient_dob as patient_birth_date', 'p.age as patient_age'])
                .where("a.admission_status = 'ADMITTED'")
                .andWhere('a.location_id = :location_id', {location_id: locationId})
                .getRawMany();*/


            const allData = await this.PatientRepository.createQueryBuilder('p')
                .innerJoin(BedAvailability, 'ba', 'ba.patient_id = p.id')
                .innerJoin(Bed, 'b', 'ba.bed_id = b.id')
                .innerJoin(WardRoom, 'wr', 'b.ward_room_id = wr.id')
                .innerJoin(Ward, 'w', 'wr.ward_id = w.id')
                .select(['p.id as patient_id', 'p.first_name as patient_first_name', 'p.last_name as patient_last_name', 'p.patient_code as patient_code', 'p.gender as patient_gender', 'p.old_birth_date as patient_birth_date', 'p.age as patient_age'])
                .addSelect(['b.id as bed_id', 'b.name as bed_name'])
                .where('w.location_id = :location_id', { location_id: locationId })
                .getRawMany();
            const patients = allData.map((a) => ({
                id: a.patient_id,
                display: this.printPatientDisplay(a),
                bed: {
                    id: a.bed_id,
                    name: a.bed_name,
                },
                new_drugs: [
                    {
                        name: "Amoxicillin 500mg",
                        prescribed_by: "Dr. Smith",
                        date_added: "2025-07-21T08:30:00Z"
                    }
                ],
                recent_tasks: [
                    {
                        id: 201,
                        type: "IV Antibiotic",
                        description: "Sodium Chloride",
                        status: "Pending",
                        scheduled_at: "2025-07-21T10:00:00Z"
                    }
                ]
            }));
            const data = {
                patients
            };
            return {
                status: "true",
                data,
                message: "Patient details retrieved successfully",
                meta_data: { total: patients.length }
            };
        } catch (error) {
            await Helper.sendErrorReport({
                error,
                module: "getPatientsWithDrugsAndTasksAtLocation",
                project: "Ipd",
                service: "PatientService",
            });
            this.LogError(error);
            return {
                status: "false",
                message: "Failed to get patients",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "TO_ADMIT_FETCH_ERROR",
            };
        }
    }

    async getPatientAllTasks(soap_id: number, startAt: string | Date, endAt: string | Date) {
        try {
            //  Normalize to consistent backend format
            const startStr = Helper.formatAsConsistentDate(startAt);
            const endStr = Helper.formatAsConsistentDate(endAt);

            //  Convert to Date for query binding
            const startDate = new Date(startStr);
            const endDate = new Date(endStr);

            let tasks = await this.TasksRepository.createQueryBuilder('t')
                // .innerJoin(Soap, 's', 's.id = t.soap_id')
                .leftJoin("non_medication_task_type", "non", "non.value = t.type")
                .select([
                    't.id as task_id',
                    "t.medicine_name AS name",
                    "non.type AS tsk_typ",
                    't.status as task_status',
                    't.scheduled_at as scheduled_at',
                    't.task_name as task_name',
                    't.category as cat',
                    `CASE 
                          WHEN t.rx_flag = 0 THEN 'Rx'
                          WHEN t.rx_flag = 1 THEN 'Rx-PRN'
                          WHEN t.rx_flag = 2 THEN 'Rx-EME'
                          ELSE 'Unknown'
                            END AS rx_type`,
                ])
                .where('t.soap_id = :soap_id', { soap_id })
                .andWhere("t.status IS NULL")
                .andWhere(new Brackets(qb => {
                    qb.where('t.rx_flag = 1') // if PRN, ignore date filter
                        .orWhere('t.scheduled_at >= :startAt AND t.scheduled_at <= :endAt', {
                            startAt: startDate,
                            endAt: endDate
                        });
                }))
                .getRawMany();

            //  Normalize output so frontend always gets the same format
            tasks = tasks.map((t) => ({
                id: t.task_id,
                description: t.cat === 'medication' ? t.name : t.task_name,
                tsk_typ: t.cat === "non-medication" ? t.tsk_typ : t.rx_type,
                status: t.task_status,
                scheduled_at: t.scheduled_at ? Helper.formatAsConsistentDate(t.scheduled_at) : "",
                dis_time: Helper.formatUtcDateTime(t.scheduled_at, 'datetime'),
            }));

            return {
                status: true,
                tasks,
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getPatientAllTasks",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                tasks: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
            };
        }
    }


    async getThePatientDetails(patientId: number) {
        try {
            const patientExist = await this.PatientRepository.findOne({ where: { id: patientId } });

            if (!patientExist) {
                return {
                    status: "false",
                    message: "Patient does not exist",
                    data: {},
                    error_message: "Patient does not exist",
                    error_code: "NO_PATIENT_FOUND",
                };
            }
            const calculatedDetails = Helper.calculateAgeAndDisplayName(patientExist);
            return {
                patient_details: calculatedDetails
            }

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getThePatientDetails",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Patient does not exist",
                error_code: "NO_PATIENT_FOUND",
                tasks: []
            }
        }
    }

    async getTheNewTreatment(prescription_id: number) {
        try {
            // 1. Check if prescription exists
            const prescriptions = await this.PrescribedMedicineRepo.find({
                where: { prescription_id }
            });

            if (!prescriptions || prescriptions.length === 0) {
                return { data: [] };
            }

            // 2. Fetch medicines with raw query
            const rawData = await this.PrescribedMedicineRepo.createQueryBuilder('pm')
                .leftJoin('medics', 'md', 'pm.medic_id = md.id')
                .select([
                    'pm.name AS name',
                    'pm.icd AS icd',
                    'pm.dosage AS dosage',
                    'pm.prescribed_at AS prescribed_at',
                    'pm.id AS pres_med_id',
                    'pm.is_task_edited AS edit_status',
                    "pm.no_of_days || ' ' || pm.duration_unit AS day",
                    "md.first_name || ' ' || md.last_name as provider_name"
                ])
                .where('pm.prescription_id = :prescriptionId', { prescriptionId: prescription_id })
                .andWhere("pm.is_task_edited IN (:...isEdited)", { isEdited: ['no', 'prn'] })
                .getRawMany();

            // 3. Format prescribed_at for each record
            const formattedData = rawData.map((row: any) => ({
                ...row,
                prescribed_at: row.prescribed_at
                    ? Helper.formatUtcDateTime(row.prescribed_at, 'date')
                    : ""
            }));

            return { data: formattedData };

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getTheNewTreatment",
                project: "ipd",
                service: "PatientService",
            });

            return {
                status: "false",
                message: "Internal server error",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_TREATMENT_ERROR"
            };
        }
    }


    async getPatientsWithDrugsAndTasksInWard(wardId: number, data: any) {
        try {
            const { start_time, end_time, limit = 5, skip = 1, isFav, medic_id } = data;

            const offset = (skip - 1) * limit;

            //  Always normalize using your helper
            const startAt = Helper.formatAsConsistentDate(start_time);
            const endAt = Helper.formatAsConsistentDate(end_time);

            //  Validation: end must be > start
            if (new Date(endAt) < new Date(startAt)) {
                return {
                    status: "false",
                    message: "End time must be greater than start time",
                    data: [],
                    error_message: "End time must be greater than start time",
                    error_code: "VALIDATION_ERROR",
                };
            }

            const countQuery = await this.AppointmentRepository.createQueryBuilder('a')
                .innerJoin(Soap, 's', 's.appointment_id = a.id')
                .innerJoin(BedAvailability, 'ba', 'ba.patient_id = a.patient_id')
                .innerJoin(Bed, 'b', 'ba.bed_id = b.id')
                .innerJoin(WardRoom, 'wr', 'b.ward_room_id = wr.id')
                .innerJoin(Ward, 'w', 'wr.ward_id = w.id')
                .leftJoin('patients', 'pt', 'pt.id =a.patient_id')
                .leftJoin(Prescription, 'p', 'p.soap_id = s.id')
                .leftJoin(MyPatient, 'mp', 'mp.patient_id = a.patient_id AND mp.deleted = false')
                // .where("a.admission_status = 'ADMITTED' OR a.admission_status = 'TO_DISCHARGE'")
                .where('a.admission_status IN (:...statuses)', {
                    statuses: ['ADMITTED', 'TO_DISCHARGE'],
                })
                .andWhere('w.id = :ward_id', { ward_id: wardId })
            const subTotal = await countQuery.getCount()
            if (isFav) {
                countQuery.andWhere('mp.deleted = false');
                countQuery.andWhere('mp.ward_id = :wardId', { wardId });
                countQuery.andWhere('mp.medic_id = :medic_id', { medic_id });
            }
            const total = await countQuery.getCount();

            const query = await this.AppointmentRepository.createQueryBuilder('a')
                .innerJoin(Soap, 's', 's.appointment_id = a.id')
                .innerJoin(BedAvailability, 'ba', 'ba.patient_id = a.patient_id')
                .innerJoin(Bed, 'b', 'ba.bed_id = b.id')
                .innerJoin(WardRoom, 'wr', 'b.ward_room_id = wr.id')
                .innerJoin(Ward, 'w', 'wr.ward_id = w.id')
                .leftJoin(Prescription, 'p', 'p.soap_id = s.id')
                .leftJoin('patients', 'pt', 'pt.id =a.patient_id')
                .leftJoin(MyPatient, 'mp', 'mp.patient_id = a.patient_id AND mp.deleted = false')
                .select([
                    'a.id as appointment_id',
                    's.id as soap_id',
                    'p.id as prescription_id',
                    'pt.patient_code AS patient_code'
                ])
                .addSelect([
                    'a.admission_number as admission_number',
                    'a.patient_id as patient_id',
                    'a.patient_first_name as patient_first_name',
                    'a.patient_last_name as patient_last_name',
                    'a.patient_gender as patient_gender',
                    'a.patient_dob as patient_birth_date',
                    'null as patient_age'
                ])
                .addSelect(['b.id as bed_id', 'b.name as bed_name'])
                .addSelect(`CASE WHEN mp.id IS NOT NULL THEN true ELSE false END`, 'is_assigned')
                // .where("a.admission_status = 'ADMITTED' OR a.admission_status = 'TO_DISCHARGE'")
                .where('a.admission_status IN (:...statuses)', {
                    statuses: ['ADMITTED', 'TO_DISCHARGE'],
                })
                .andWhere('w.id = :ward_id', { ward_id: wardId })
                .limit(limit)
                .offset(offset)

            if (isFav) {
                query.andWhere('mp.deleted = false');
                query.andWhere('mp.ward_id = :wardId', { wardId });
                query.andWhere('mp.medic_id = :medic_id', { medic_id });
            }
            const allData = await query.getRawMany();

            let recent_tasks: any[] = [];
            let display: any = {};
            let new_treatment: any[] = []


            let patients = allData.map((a) => ({
                id: a.patient_id,
                display: display, // filled later
                soap: a.soap_id,
                admission_number: a.admission_number,
                is_assigned: a.is_assigned,
                patient_code: a.patient_code,
                prescription_id: a.prescription_id,
                new_treatment: new_treatment,
                bed: {
                    id: a.bed_id,
                    name: a.bed_name,
                },
                recent_tasks: recent_tasks
            }));

            //  Attach tasks in normalized date range
            for (const patient of patients) {
                let tasks = await this.getPatientAllTasks(
                    patient.soap,
                    new Date(startAt),
                    new Date(endAt)
                );
                patient.recent_tasks = tasks.tasks;
            }

            //  Attach patient details
            for (const patient of patients) {
                let patientDetails = await this.getThePatientDetails(patient.id);
                patient.display = patientDetails.patient_details;
                const resData = await this.checkPatientAssignmentStatus(patient.id, medic_id)
                patient.is_assigned = resData?.color

            }
            for (const patient of patients) {
                let newTreatment = await this.getTheNewTreatment(patient.prescription_id);
                patient.new_treatment = newTreatment.data;
            }

            return {
                status: "true",
                data: { patients },
                message: "Patient details retrieved successfully",
                meta_data: { total: total, sub_total: subTotal }
            };
        } catch (error) {
            await Helper.sendErrorReport({
                error,
                module: "getPatientsWithDrugsAndTasksAtLocation",
                project: "Ipd",
                service: "PatientService",
            });
            this.LogError(error);
            return {

                status: "false",
                message: "Failed to get patients",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "TO_ADMIT_FETCH_ERROR",
            };
        }
    }


    async gePatientListInWard(wardId: any) {
        try {
            const dataRec = await this.AdtRecordRepository.createQueryBuilder("adt")
                .leftJoin("patients", "pt", "pt.id = adt.patient_id")
                .select([
                    "adt.soap_id AS soap_id",
                    "adt.patient_id AS patient_id",
                    "CONCAT(pt.first_name, ' ', pt.last_name) AS name",
                ])
                .where("adt.ward_id = :wardId", { wardId })
                .andWhere("adt.adt_type = :adtType", { adtType: "ADMIT" })
                .getRawMany();



            return {
                status: "true",
                message: "medic id fetch successfully",
                data: dataRec,
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "gePatientListInWard",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch non-medication task types",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_NON_MED_TASK_TYPE_ERROR",
            };
        }
    }


    async assignPatientToNurse(data: any, created_by: number) {
        try {
            const { patient_id, medic_id, ward_id } = data;

            const existing = await this.MyPatientRepository.findOne({
                where: { patient_id, deleted: false }
            });

            if (existing) {
                return {
                    status: "true",
                    message: "Patient is already assigned to a nurse",
                    data: {},
                    error_message: "Duplicate assignment not allowed",
                    error_code: "DUPLICATE_ASSIGNMENT",
                };
            }

            const assignment = this.MyPatientRepository.create({ patient_id, medic_id, ward_id, deleted: false, created_by });
            await this.MyPatientRepository.save(assignment);

            return {
                status: "true",
                message: "Patient assigned to nurse successfully",
                data: { patient_id, medic_id }
            };

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "assignPatientToNurse",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to assign patient to nurse",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "ASSIGN_PATIENT_ERROR",
            };
        }
    }

    async deleteAssignedPatientToNurse(patient_id: any, updated_by: number) {
        try {
            const existing = await this.MyPatientRepository.findOne({
                where: { patient_id, deleted: false }
            });

            if (!existing) {
                return {
                    status: "false",
                    message: "Patient is not assigned to any nurse",
                    data: {},
                    error_message: "No active assignment found",
                    error_code: "NO_ASSIGNMENT_FOUND",
                };
            }
            await this.MyPatientRepository.update(existing.id, { deleted: true, updated_by });

            return {
                status: "true",
                message: "Assignment removed successfully",
                data: { patient_id },
            };

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "deleteAssignedPatientToNurse",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to delete assignment",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "DELETE_ASSIGNMENT_ERROR",
            };
        }
    }

    async getAssignedPatientCount(data: any) {
        try {
            const { medic_id, ward_id } = data

            const count = await this.MyPatientRepository.count({ where: { medic_id, ward_id, deleted: false } });
            return {
                status: "true",
                message: "Assigned patient count fetched successfully",
                data: { medic_id, assigned_patient_count: count }
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getAssignedPatientCount",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch assigned patient count",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "FETCH_COUNT_ERROR",
            };
        }
    }

    async getPatientDetailsById(data: any) {
        const { id: patient_id, soap_id } = data

        try {
            const patientExist = await this.PatientRepository.findOne({ where: { id: patient_id } });

            if (!patientExist) {
                return {
                    status: "false",
                    message: "Patient does not exist",
                    data: {},
                    error_message: "Patient does not exist",
                    error_code: "NO_PATIENT_FOUND",
                };
            }
            const soapData = await this.SoapRepository.findOne({ where: { id: soap_id } })
            if (!soapData) {
                return {
                    status: "false",
                    message: "soap does not exist",
                    data: {},
                    error_message: "soap does not exist",
                    error_code: "NO_PATIENT_FOUND",
                };
            }

            const appointmentData = await this.AppointmentRepository.findOne({ where: { id: soapData.appointment_id } })
            if (!appointmentData) {
                return {
                    status: "false",
                    message: "appointment data does not exist",
                    data: {},
                    error_message: "appointment data not exist",
                    error_code: "NO_PATIENT_FOUND",
                };
            }
            const admitted_date = appointmentData.admission_time ? Helper.formatUtcDateTime(appointmentData.admission_time instanceof Date ? appointmentData.admission_time.toISOString() : appointmentData.admission_time, "date") : "";



            const patientData = await this.PatientRepository
                .createQueryBuilder('p')
                .leftJoin(Vital, 'v', 'v.patient_id = p.id')
                .leftJoin(Address, 'a', 'a.owner_id = p.id AND a.owner_type = :ownerType', {
                    ownerType: 'Patient'
                })
                .leftJoin('kinships', 'k', 'p.urgent_contact_ref_kinship_code = k.code')
                .leftJoin(BloodType, 'b', 'p.ref_blood_type_code = b.code')


                .select([
                    'p.id as patient_id',
                    'p.full_name as full_name',
                    'p.email as email',
                    'p.mobile_phone as mobile_phone',
                    'p.gender as gender',
                    'p.age as age',
                    'p.urgent_contact_first_name as urgent_contact_first_name',
                    'p.urgent_contact_last_name as urgent_contact_last_name',
                    'p.urgent_contact_mobile_phone as urgent_contact_mobile_phone',
                    'v.weight as weight',
                    'v.height as height',
                    'k.name as urgent_contact_relationship',
                    "TRIM(COALESCE(p.urgent_contact_first_name, '') || ' ' || COALESCE(p.urgent_contact_last_name, '')) AS urgent_contact_name",
                    'b.name as blood_group',

                    `LPAD(p.day_of_birth::text, 2, '0') || '/' || LPAD(p.month_of_birth::text, 2, '0') || '/' || p.year_of_birth as dob`,// logic correction - need connect with

                    `concat_ws(
                        ', ',
                        NULLIF(TRIM(a.street_line_one), ''),
                        NULLIF(TRIM(a.street_line_two), ''),
                        NULLIF(TRIM(a.city), ''),
                        NULLIF(TRIM(a.state), '')
                    )
                    || COALESCE(
                        CASE WHEN NULLIF(TRIM(a.postal_code), '') IS NOT NULL
                                THEN ' - ' || TRIM(a.postal_code)
                        END,
                        ''
                        ) AS address_details`,



                ])
                .where('p.id = :patient_id', { patient_id })
                .getRawOne();

            // 🔹 Create separate object for helper output
            const calculatedDetails = Helper.calculateAgeAndDisplayName(patientExist);
            // const profile_image = patientExist.profile_image_path ? patientExist.profile_image_path : process.env.DEFAULT_AVATAR

            const profile_image = await Helper.getProfileImagePath(patientExist)
            // const admitted_date = admission_date? Helper.formatUtcDateTime(admission_date, 'date'):""

            const adtRecord = await this.AdtRecordRepository.createQueryBuilder("adt")
                .leftJoinAndSelect("wards", "w", "w.id = adt.ward_id")
                .leftJoinAndSelect("beds", "b", "b.id = adt.bed_id")
                .where("adt.patient_id = :patientId", { patientId: patient_id })
                .orderBy("adt.id", "DESC")
                .select([
                    "adt.id",
                    "w.id as ward_id",
                    "w.name as ward_name",
                    "b.id as bid",
                    "b.name as bed_name"
                ])
                .getRawOne();




            const bed_details = adtRecord
                ? `${adtRecord?.bed_name} (ward: ${adtRecord?.ward_name})`
                : null;


            return {
                status: "true",
                message: "Patient details fetched successfully",
                data: {
                    ...patientData,
                    ...calculatedDetails,
                    bed_details: bed_details,
                    admitted_date: admitted_date,
                    profile_image,
                }
            };

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getPatientDetailsById",
                project: "ipd",
                service: "PatientService",
            });

            return {
                status: "false",
                message: "Failed to fetch patient data",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "FETCH_PATIENT_DATA",
            };
        }
    }
    // my-patient.service.ts

    async checkPatientAssignmentStatus(patient_id: number, medic_id: number) {
        try {
            const existing = await this.MyPatientRepository.findOne({
                where: { patient_id },
                order: { deleted: "ASC" },
            });

            if (!existing) {
                return {
                    status: "true",
                    color: "gray",
                    message: "Patient not assigned or record deleted",
                };

            }
            if (

                existing.deleted === false &&
                (existing.patient_id === patient_id &&
                    existing.medic_id === medic_id)
            ) {
                return {
                    status: "true",
                    color: "green",
                    message: "Patient assigned to this medic",
                };
            }
            if (existing.patient_id === patient_id && existing.medic_id !== medic_id && existing.deleted === false) {
                return {
                    status: "true",
                    color: "red",
                    message: "Patient assigned to a different medic",
                };
            }
            if (existing.patient_id === patient_id && existing.deleted === true) {
                return {
                    status: "true",
                    color: "gray",
                    message: "Patient not assigned or record deleted",
                };

            }


        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "checkPatientAssignmentStatus",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to check patient assignment",
                color: null,
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "CHECK_ASSIGNMENT_ERROR",
            };
        }
    }



    async saveDrugTask(data: any) {
        try {
            const {
                patient_id,
                scheduled_at,
                dosage,
                subsequent_schedule_at,
                start_date,
                category,
                soap_id,
                complete_medicine_id,
                user_id,
                prescription_medicines_id
            } = data;




            const day = data.day.match(/\d+/)?.[0] || "0";
            const startDate = new Date(start_date);

            const soapData = await this.SoapRepository.findOne({ where: { id: soap_id } })
            if (!soapData) {
                return {
                    status: "false",
                    message: "soap id not found",
                    data: {},
                    error_message: "soap id not found",
                    error_code: "save drug chart",
                };
            }
            const Medic_data = await this.medicRepo.findOne({ where: { id: soapData.medic_id } });
            if (!Medic_data) {
                return {
                    status: "false",
                    message: "Medics id not found",
                    data: {},
                    error_message: "Medics id not found",
                    error_code: "save drug chart",
                };
            }
            const userData = await this.UserRepo.findOne({ where: { id: user_id } });
            if (!userData) {
                return {
                    status: "false",
                    message: "User id not found",
                    data: {},
                    error_message: "User id not found",
                    error_code: "save drug chart",
                };
            }

            const medic_name = `${Medic_data.first_name} ${Medic_data.last_name}`;
            const user_name = `${userData.first_name} ${userData.last_name}`;

            // 2. Validate medicine
            const complete_medicine = await this.completeMedicinesRepo.findOne({
                where: { medicine_id: complete_medicine_id }
            });

            // 3. Save DrugChart
            const chart = new DrugChart();
            chart.complete_medicine_id = complete_medicine_id;
            chart.medic_id = soapData.medic_id;
            chart.patient_id = patient_id;
            chart.notes = data.note;
            chart.prescription_medicines_id = prescription_medicines_id;

            // Add scheduled_at values (tsch slots)
            data.scheduled_at.forEach((s: any) => {
                const scheduledDate = s.time ? Helper.formatAsConsistentDate(s.time) : null

                const key = `tsch${s.tsch}` as keyof DrugChart;
                (chart as any)[key] = scheduledDate;

                if (!s.time) {
                    const key = `t_flag${s.tsch}` as keyof DrugChart;
                    (chart as any)[key] = true;
                }
            });

            // Add subsequent_schedule_at values (nsch slots)
            data.subsequent_schedule_at.forEach((s: any) => {
                const scheduledDate = s.time ? Helper.formatAsConsistentDate(s.time) : null
                const key = `nsch${s.nsch}` as keyof DrugChart;
                (chart as any)[key] = scheduledDate;
            });

            const drugRecord = await this.DrugChartRepo.save(chart);
            // 4. Update prescription
            await this.PrescribedMedicineRepo.update(
                { id: prescription_medicines_id },
                { is_task_edited: "yes" }
            );

            // 5. Prepare tasks
            const recordsToInsert: any[] = [];

            // Day 1 — use scheduled_at
            for (const slot of scheduled_at) {
                if (slot.time) {
                    const scheduledDate = Helper.formatAsConsistentDate(slot.time);

                    recordsToInsert.push({
                        complete_medicine_id,
                        soap_id,
                        patient_id,
                        scheduled_at: scheduledDate,
                        slot_id: slot.tsch,
                        category,
                        medic_id: soapData.medic_id,
                        prescription_medicines_id,
                        medicine_name: complete_medicine?.name,
                        dosage,
                        medic_name,
                        created_by: user_name,
                        rx_flag: 0,
                        drugchart_id: drugRecord.id,
                        updated_by: user_id
                    });
                }
            }

            // From Day 2 onwards → use subsequent_schedule_at
            for (let i = 1; i < day; i++) {
                for (const slot of subsequent_schedule_at) {
                    if (slot.time) {
                        let scheduledDate = moment(slot.time)
                            .add(i, "days")
                            .format("YYYY-MM-DDTHH:mm:ss");

                        recordsToInsert.push({
                            complete_medicine_id,
                            soap_id,
                            patient_id,
                            scheduled_at: scheduledDate,
                            slot_id: slot.nsch,
                            category,
                            medic_id: soapData.medic_id,
                            prescription_medicines_id,
                            medicine_name: complete_medicine?.name,
                            dosage,
                            medic_name,
                            created_by: user_name,
                            rx_flag: 0,
                            drugchart_id: drugRecord.id,
                            updated_by: user_id
                        });
                    }
                }
            }

            await this.TasksRepository.save(recordsToInsert);

            return {
                status: "true",
                message: "Drug tasks saved successfully",
                data: { recordsToInsert }
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getPatientDetailsById",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Failed to save drug tasks",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "SAVE_DRUG_TASK_ERROR",
            };
        }
    }

    async savePRNTask(data: any) {
        const scheduled_at = moment().toDate();
        try {
            const {
                patient_id,
                dosage,
                category,
                soap_id,
                complete_medicine_id,
                medic_id,
                prescription_medicines_id,
                notes,
            } = data;

            await this.PrescribedMedicineRepo.update(
                { id: prescription_medicines_id },
                { is_task_edited: "prn-no" }
            );

            const Medic_data = await this.medicRepo.findOne({ where: { id: medic_id } });
            if (!Medic_data) {
                return {
                    status: "false",
                    message: "Medics id not found",
                    data: {},
                    error_message: "Medics id not found",
                    error_code: "save drug chart",
                };
            }
            const medic_name = `${Medic_data.first_name} ${Medic_data.last_name}`;
            const complete_medicine = await this.completeMedicinesRepo.findOne({
                where: { medicine_id: complete_medicine_id }
            });

            if (!complete_medicine) {
                return {
                    status: "false",
                    message: "medicine not found",
                    data: {},
                    error_message: "medicine not found",
                    error_code: "save PRN task",
                };
            }

            await this.TasksRepository.save({ patient_id, dosage, category, soap_id, complete_medicine_id, prescription_medicines_id, notes, medic_name, medicine_name: complete_medicine.name, rx_flag: 1 });

            return {
                status: "true",
                message: "PRN tasks saved successfully",
                data: {}
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "savePRNTask",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Failed to save drug tasks",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "SAVE_PRN_TASK_ERROR",
            };
        }
    }

    async editDrugTask(data: any) {
        try {
            const {
                patient_id,
                scheduled_at,
                subsequent_schedule_at,
                start_date,
                category,
                soap_id,
                complete_medicine_id,
                user_id,
                drugchart_id,
                prescription_medicines_id,
                dosage,
            } = data;
            const day = Number(data.day.match(/\d+/)?.[0] ?? 0);

            // 1. Check if DrugChart exists
            const complete_medicine = await this.completeMedicinesRepo.findOne({
                where: { medicine_id: complete_medicine_id }
            });

            const soapData = await this.SoapRepository.findOne({ where: { id: soap_id } })
            if (!soapData) {
                return {
                    status: "false",
                    message: "soap id not found",
                    data: {},
                    error_message: "soap id not found",
                    error_code: "save drug chart",
                };
            }
            const Medic_data = await this.medicRepo.findOne({ where: { id: soapData.medic_id } });
            if (!Medic_data) {
                return {
                    status: "false",
                    message: "Medics id not found",
                    data: {},
                    error_message: "Medics id not found",
                    error_code: "save drug chart",
                };
            }
            const userData = await this.UserRepo.findOne({ where: { id: user_id } });
            if (!userData) {
                return {
                    status: "false",
                    message: "User id not found",
                    data: {},
                    error_message: "User id not found",
                    error_code: "save drug chart",
                };
            }

            const medic_name = `${Medic_data.first_name} ${Medic_data.last_name}`;
            const user_name = `${userData.first_name} ${userData.last_name}`;


            const checkDrugCHartRecord = await this.DrugChartRepo.findOne({ where: { id: drugchart_id } });
            if (!checkDrugCHartRecord) {
                return {
                    status: "false",
                    message: "Failed to edit drug task",
                    data: {},
                    error_code: "EDIT_DRUG_TASK_ERROR",
                };
            }

            // 2. Update DrugChart with formatted dates, with new date 
            const chart: any = {};
            data.scheduled_at.forEach((s: any) => {
                const scheduledDate = s.time ? Helper.formatAsConsistentDate(s.time) : null
                const key = `tsch${s.tsch}` as keyof DrugChart;
                chart[key] = scheduledDate;
            });

            data.subsequent_schedule_at.forEach((s: any) => {
                const scheduledDate = s.time ? Helper.formatAsConsistentDate(s.time) : null
                const key = `nsch${s.nsch}` as keyof DrugChart;
                chart[key] = scheduledDate;
            });

            await this.DrugChartRepo.update({ id: drugchart_id }, chart);

            // 3. Void existing tasks (future only)
            const existingTask = await this.TasksRepository.find({
                where: {
                    patient_id: patient_id,
                    soap_id: soap_id,
                    complete_medicine_id: complete_medicine_id,
                    drugchart_id: drugchart_id,
                    scheduled_at: MoreThanOrEqual(new Date()),
                },
            });


            for (let task of existingTask) {
                await this.TasksRepository.update(task.id, { voided: true });
            }

            // 4. Prepare new tasks
            const recordsToInsert: any[] = [];

            // Day 1 slots
            for (const slot of scheduled_at) {
                const scheduledDate = new Date(slot.time);
                const todayDate = new Date();
                if (slot.time) {
                    if (todayDate < new Date(scheduledDate)) {
                        recordsToInsert.push({
                            complete_medicine_id,
                            soap_id,
                            patient_id,
                            scheduled_at: scheduledDate,
                            slot_id: slot.tsch,
                            category,
                            medic_id: soapData.medic_id,
                            prescription_medicines_id,
                            medicine_name: complete_medicine?.name,
                            dosage,
                            medic_name,
                            created_by: user_name,
                            rx_flag: 0,
                            drugchart_id,
                            updated_by: user_id
                        });
                    }
                }
            }

            // From Day 2 onwards
            for (let i = 1; i < day; i++) {
                for (const slot of subsequent_schedule_at) {
                    if (slot.time) {
                        const scheduledDate = moment(slot.time)
                            .add(i, "days")
                            .format("YYYY-MM-DDTHH:mm:ss");

                        const todayDate = new Date();
                        if (todayDate < new Date(scheduledDate)) {
                            recordsToInsert.push({

                                complete_medicine_id,
                                soap_id,
                                patient_id,
                                scheduled_at: scheduledDate,
                                slot_id: slot.nsch,
                                category,
                                medic_id: soapData.medic_id,
                                prescription_medicines_id,
                                medicine_name: complete_medicine?.name,
                                dosage,
                                medic_name,
                                created_by: user_name,
                                rx_flag: 0,
                                drugchart_id,
                                updated_by: user_id
                            });
                        }
                    }
                }
            }

            // 5. Save new tasks

            await this.TasksRepository.save(recordsToInsert);
            return { status: "true", data: {}, message: "slots updated successfully" };

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "editDrugTask",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to edit drug task",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "EDIT_DRUG_TASK_ERROR",
            };
        }
    }

    async getPrnTaskForAllShift(soap_id: number, min: number, max: number) {


        try {

            const tasks = await this.TasksRepository.createQueryBuilder("task")
                .leftJoin(
                    "non_medication_task_type",
                    "non",
                    "non.value = task.type"
                )
                .leftJoin("medics", "md", "md.id = task.medic_id")
                .select([
                    "task.id AS id",
                    "task.scheduled_at AS sch_time",
                    "task.slot_id AS slot_id",
                    "task.status AS status",
                    "task.category AS cat",
                    "task.task_name AS task_name",
                    "task.administered_time AS act_time",
                    "task.medicine_name AS tsk_nm",
                    "task.dosage AS tsk_ln",
                    `md.first_name || ' ' || md.last_name AS created_nm`,
                    `CASE 
                          WHEN task.rx_flag = 0 THEN 'Rx'
                          WHEN task.rx_flag = 1 THEN 'Rx-PRN'
                          WHEN task.rx_flag = 2 THEN 'Rx-EME'
                          ELSE 'Unknown'
                      END AS tsk_typ`,
                    'task.prescription_medicines_id as prescription_medicines_id',


                ])
                .where("task.soap_id = :soap_id", { soap_id })
                .andWhere("task.voided = false")
                .andWhere("task.rx_flag = 1")
                .andWhere("task.administered_time IS NULL")
                .getRawMany();

            //  Add display fields
            const status_list: { label: string; values: string }[] = [
                { label: "Completed", values: "completed" }
            ];
            const tasksWithDisplay = await Promise.all(
                tasks.map(async (t) => {
                    const mod = (t.status === "completed" || t.status === "ad_late" || t.status === 'stop') ? "disabled" : "";

                    return {
                        id: t.id,
                        status: t.status,
                        cat: t.cat,
                        tsk_ln: t.tsk_ln,
                        sch_time: Helper.formatAsConsistentDate(t.sch_time),
                        act_time: t.act_time
                            ? Helper.formatAsConsistentDate(t.act_time)
                            : null,
                        dis_sch_time: Helper.formatUtcDateTime(t.sch_time, "time"),
                        dis_act_time: Helper.formatUtcDateTime(t.act_time, "time"),
                        display_type: await Helper.getTaskStatus(t.sch_time, t.act_time, min, max, t.status),
                        tsk_nm: t.tsk_nm,
                        tsk_typ: t.tsk_typ,
                        mod,
                        prescription_medicines_id: t.prescription_medicines_id,
                        status_list


                    };
                })
            );

            return {
                status: "true",
                message: "Today’s tasks fetched successfully",
                data: tasksWithDisplay
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getPrnTaskForAllShift",
                project: "ipd",
                service: "PatientService",
            });

            return {
                status: "false",
                message: "Failed to fetch today’s tasks",
                data: [],
                error_message:
                    error instanceof Error ? error.message : "Unknown error",
                error_code: "TODAY_TASKS_ERROR",
            };
        }
    }

    async getTodayTasks(data: any) {
        try {
            const { patient_id, start_time, end_time, filter_status, soap_id, clinic_id } = data;
            const tolerance = 30;

            //  Always normalize to backend format
            const startOfDay = Helper.formatAsConsistentDate(start_time);
            const endOfDay = Helper.formatAsConsistentDate(end_time);

            const MINS_TO_ADM_LATE = await this.getClinicSettings(clinic_id, 'MINS_TO_ADM_LATE')// min time
            const MINS_TO_SHOW_LATE = await this.getClinicSettings(clinic_id, 'MINS_TO_SHOW_LATE')// max time
            const min = Number(MINS_TO_ADM_LATE.value)
            const max = Number(MINS_TO_SHOW_LATE.value)

            // Query tasks for this patient today
            const tasks = await this.TasksRepository.createQueryBuilder("task")
                .leftJoin(
                    "non_medication_task_type",
                    "non",
                    "non.value = task.type"
                )
                .leftJoin("medics", "md", "md.id = task.medic_id")
                .select([
                    "task.id AS id",
                    "task.scheduled_at AS sch_time",
                    "task.slot_id AS slot_id",
                    "task.status AS status",
                    "task.category AS cat",
                    "task.task_name AS task_name",
                    "task.administered_time AS act_time",
                    "non.type AS tsk_typ",
                    "task.medicine_name AS medicine_name",
                    "task.dosage AS tsk_ln",
                    `md.first_name || ' ' || md.last_name AS created_nm`,
                    `CASE 
                          WHEN task.rx_flag = 0 THEN 'Rx'
                          WHEN task.rx_flag = 1 THEN 'Rx-PRN'
                          WHEN task.rx_flag = 2 THEN 'Rx-EME'
                          ELSE 'Unknown'
                      END AS rx_type`,
                    'task.prescription_medicines_id as prescription_medicines_id'
                ])
                .where("task.patient_id = :patient_id", { patient_id })
                .where("task.soap_id = :soap_id", { soap_id })
                .andWhere("task.voided = false")
                .andWhere("task.scheduled_at BETWEEN :startOfDay AND :endOfDay", {
                    startOfDay,
                    endOfDay,
                })
                // .andWhere("task.rx_flag != 1")
                .orderBy("task.scheduled_at", "ASC")
                .getRawMany();

            //  Add display fields
            const status_list: { label: string; values: string }[] = [
                { label: "Completed", values: "completed" },
                { label: "Skipped", values: "skip" },
                { label: "Unskip", values: "unskip" }
            ];

            const tasksWithDisplay = await Promise.all(
                tasks.map(async (t) => {
                    const tsk_nm = t.cat === "non-medication" ? t.task_name : t.medicine_name;
                    const tsk_typ = t.cat === "non-medication" ? t.tsk_typ : t.rx_type;
                    const mod = (t.status === "completed" || t.status === "ad_late" || t.status === 'stop') ? "disabled" : "";

                    return {
                        id: t.id,
                        status: t.status,
                        cat: t.cat,
                        tsk_ln: t.tsk_ln,
                        sch_time: Helper.formatAsConsistentDate(t.sch_time),
                        act_time: t.act_time
                            ? Helper.formatAsConsistentDate(t.act_time)
                            : null,
                        dis_sch_time: Helper.formatUtcDateTime(t.sch_time, "time"),
                        dis_act_time: Helper.formatUtcDateTime(t.act_time, "time"),
                        display_type: await Helper.getTaskStatus(t.sch_time, t.act_time, min, max, t.status),
                        tsk_nm,
                        tsk_typ,
                        mod,
                        prescription_medicines_id: t.prescription_medicines_id,
                        status_list

                    };
                })
            );
            const PrnTaskResponse: any = await this.getPrnTaskForAllShift(soap_id, min, max)
            const PrnTask = PrnTaskResponse.data || []
            const mergedArray = [...PrnTask, ...tasksWithDisplay]

            const dataWithFilter =
                filter_status === "all"
                    ? mergedArray
                    : mergedArray.filter((t) => t.display_type === filter_status);

            return {
                status: "true",
                message: "Today’s tasks fetched successfully",
                data: dataWithFilter
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getTodayTasks",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch today’s tasks",
                data: [],
                error_message:
                    error instanceof Error ? error.message : "Unknown error",
                error_code: "TODAY_TASKS_ERROR",
            };
        }
    }

    // emer task 
    async addMedicationTask(data: any) {
        const current_date = moment().toDate();
        try {
            const {
                scheduled_day,
                scheduled_time,
                medicine_id,
                patient_id,
                name,
                dosage,
                notes,
                soap_id,
                medic_id,
                user_id,
                category,
                type
            } = data;

            let complete_medicine_id = medicine_id.replace("M-", "");
            const complete_medicine = await this.completeMedicinesRepo.findOne({
                where: { medicine_id: complete_medicine_id }
            });

            if (!complete_medicine) {
                return {
                    status: "false",
                    message: "Medicine Id not found",
                    data: {},
                    error_code: "ADD_MEDICATION_TASK_ERROR",
                };
            }

            const Medic_data = await this.medicRepo.findOne({ where: { id: medic_id } });
            if (!Medic_data) {
                return {
                    status: "false",
                    message: "Medics id not found",
                    data: {},
                    error_message: "Medics id not found",
                    error_code: "ADD_MEDICATION_TASK_ERROR",
                };
            }

            const userData = await this.UserRepo.findOne({ where: { id: user_id } });
            if (!userData) {
                return {
                    status: "false",
                    message: "User id not found",
                    data: {},
                    error_message: "User id not found",
                    error_code: "save drug chart",
                };
            }

            const medic_name = `${Medic_data.first_name} ${Medic_data.last_name}`;
            const user_name = `${userData.first_name} ${userData.last_name}`;


            //  Merge date + time and normalize
            const scheduled_at = Helper.mergeDateAndTime(scheduled_day, scheduled_time);

            const prescriptionData = await this.PrescriptionRepo.findOne({
                where: { soap_id: soap_id }
            });

            if (!prescriptionData) {
                return {
                    status: "false",
                    message: "Failed to add PRN data. Soap Id not found",
                    data: {},
                    error_code: "ADD_MEDICATION_TASK_ERROR",
                };
            }

            // Save prescribed medicine
            const query = await this.PrescribedMedicineRepo.create({
                medicine_id: complete_medicine_id,
                dosage,
                patient_id,
                complete_medicine_id,
                name,
                medic_id,
                prescribed_by: "nurse",
                prescription_id: prescriptionData.id,
                prescribed_at: current_date,
                rx_flag: 2,
                is_task_edited: 'emer',
                is_acknowledged: 'no',
                created_at: new Date()

            });
            const prescribed_med_data = await this.PrescribedMedicineRepo.save(query);

            // Save task
            const task = this.TasksRepository.create({
                soap_id,
                complete_medicine_id,
                patient_id,
                scheduled_at,
                notes,
                category,
                medicine_name: complete_medicine.name,
                dosage,
                medic_id,
                medic_name,
                created_by: user_name,
                rx_flag: 2,
                prescription_medicines_id: prescribed_med_data.id,
                administered_time: current_date, // changes for as soon as we created emer task it should completed 
                status: "completed",
                updated_by: user_id

            });
            await this.TasksRepository.save(task);

            return {
                status: "true",
                data: task,
                message: "Medication Task saved successfully",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "addMedicationTask",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to add PRN data",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "ADD_MEDICATION_TASK_ERROR",
            };
        }
    }

    async addNonMedicationTask(data: any) {
        try {
            const {
                soap_id,
                patient_id,
                type,
                task_name,
                category,
                notes,
                user_id,
                scheduled_at
            } = data;

            //  Ensure medic exists (optional but safer)
            // const Medic_data = await this.medicRepo.findOne({ where: { id: medic_id } });
            // if (!Medic_data) {
            //     return {
            //         status: "false",
            //         message: "Medic id not found",
            //         data: {},
            //         error_message: "Medic id not found",
            //         error_code: "ADD_NON_MEDICATION_TASK_ERROR",
            //     };
            // }
            // const medic_name = `${Medic_data.first_name} ${Medic_data.last_name}`;
            const userData = await this.UserRepo.findOne({ where: { id: user_id } });
            if (!userData) {
                return {
                    status: "false",
                    message: "User id not found",
                    data: {},
                    error_message: "User id not found",
                    error_code: "save drug chart",
                };
            }
            const user_name = `${userData.first_name} ${userData.last_name}`;


            // Normalize scheduled_at into consistent format
            const normalizedScheduledAt = Helper.formatAsConsistentDate(scheduled_at);

            const nonMedicTask = this.TasksRepository.create({
                soap_id,
                patient_id,
                category,
                type,
                task_name,
                notes,
                // medic_id,
                // medic_name,
                created_by: user_name,
                scheduled_at: normalizedScheduledAt,
                updated_by: user_id
            });

            await this.TasksRepository.save(nonMedicTask);

            return {
                status: "true",
                message: "Non-medication Task added successfully",
                data: nonMedicTask,
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "addNonMedicationTask",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to add Non-medication Task",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "ADD_NON_MEDICATION_TASK_ERROR",
            };
        }
    }

    // Modified getDrugChartDetails to return time_slots and medications structure


    async getDrugChartDetails(data: any) {
        try {
            const startTime = new Date(data.start_time);
            const endTime = new Date(data.end_time);
            const patient_id = data.patient_id;

            const clinic_id = data.clinic_id


            const MINS_TO_ADM_LATE = await this.getClinicSettings(clinic_id, 'MINS_TO_ADM_LATE')// min time
            const MINS_TO_SHOW_LATE = await this.getClinicSettings(clinic_id, 'MINS_TO_SHOW_LATE')// max time
            const DRUG_CHART_TIME_INTERVAL = await this.getClinicSettings(clinic_id, 'DRUG_CHART_TIME_INTERVAL')
            const slot_time_from_setting = DRUG_CHART_TIME_INTERVAL.value
            const slot_time = slot_time_from_setting ? parseInt(slot_time_from_setting) : 30;
            const min = Number(MINS_TO_ADM_LATE.value)
            const max = Number(MINS_TO_SHOW_LATE.value)

            if (!startTime || !endTime || !patient_id) {
                return {
                    status: "false",
                    message: "startTime, endTime, and patient_id are required",
                    data: {},
                    error_message: "Missing parameters",
                    error_code: "VALIDATION_ERROR",
                };
            }

            const tasks = await this.TasksRepository.createQueryBuilder("task")
                .leftJoin("prescribed_medicines", "pm", "task.prescription_medicines_id = pm.id")
                .select([
                    "task.id AS id",
                    "task.scheduled_at AS scheduled_at",
                    "task.administered_time AS actual_time",
                    "task.created_by AS created_by",
                    "task.status AS status",
                    "task.notes AS notes",
                    "pm.name AS medicine_name",
                    "pm.dosage AS dosage",
                    "task.complete_medicine_id AS complete_medicine_id"
                ])
                .where("task.scheduled_at BETWEEN :startTime AND :endTime", { startTime, endTime })
                .andWhere("task.patient_id = :patient_id", { patient_id })
                .andWhere("task.voided = false")
                .andWhere("task.category = 'medication'")
                .orderBy("task.scheduled_at", "ASC")
                .getRawMany();

            const time_slots = [];
            const slotMap: Record<string, string> = {};
            const momentStart = moment(startTime);
            const momentEnd = moment(endTime);
            let slotCounter = 1;
            let current = momentStart.clone();

            while (current.isBefore(momentEnd)) {
                const key = `s${slotCounter}`;
                time_slots.push({
                    time: current.format("hh:mm A"),
                    key,
                });
                slotMap[key] = current.clone().format("HH:mm");
                current.add(slot_time, "minutes");
                slotCounter++;
            }

            const grouped: Record<string, any> = {};

            for (const item of tasks) {
                const med_key = item.complete_medicine_id || item.medicine_name;

                if (!grouped[med_key]) {
                    grouped[med_key] = {
                        med_nm: item.medicine_name,
                        dosage: item.dosage,
                        route: "Oral",
                        task: [],
                    };
                }

                // find slot key for scheduled time
                const schTime = moment(item.scheduled_at);
                let matchedKey = null;
                let i = 0;
                let slotStart = moment(startTime);

                while (i < time_slots.length) {
                    const slotEnd = slotStart.clone().add(slot_time, 'minutes');
                    if (schTime.isSameOrAfter(slotStart) && schTime.isBefore(slotEnd)) {
                        matchedKey = `s${i + 1}`;
                        break;
                    }
                    slotStart.add(slot_time, 'minutes');
                    i++;
                }

                if (matchedKey) {
                    const displayStatus = await Helper.getTaskStatus(item.scheduled_at, item.actual_time, min, max, item.status);
                    grouped[med_key].task.push({
                        [matchedKey]: {
                            status: displayStatus,
                            nurse: item.created_by || "--",
                            notes: item.notes,
                            time: moment(item.scheduled_at).format("hh:mm A")
                        }
                    });
                }
            }

            return {
                status: "true",
                message: "Drug chart fetched successfully",
                data: {
                    time_slots,
                    medications: Object.values(grouped)
                },
                error_message: "",
                error_code: ""
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getDrugChartDetails",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch medication schedule",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_MEDICATION_SCHEDULE_ERROR",
            };
        }
    }



    // 🔹 Helper for consistent formatting
    private formatAsConsistentDate(date: Date | string): string {
        return moment(date).format("YYYY-MM-DDTHH:mm:ss"); // no timezone, consistent backend format
    }


    private printPatientDisplay(data: any) {
        let age;
        let m;
        if (data.patient_age && typeof data.patient_age !== 'undefined') {
            age = data.patient_age;
        } else {
            age = moment().diff(data.patient_birth_date, 'year');
            if (age < 1) {
                m = moment().diff(data.patient_birth_date, 'month');
            }
        }
        let patientFullName = data.patient_first_name + ' ' + data.patient_last_name;
        return patientFullName.trim() + '|' + data.patient_gender + '|' + (age == 0 ? `${m}M` : `${age}Y`);
    }

    async userShiftOLD(data: { soap_id: number; patient_id: number; health_clinic_id: number; location_id: number }) {
        try {
            const { soap_id, patient_id, health_clinic_id, location_id } = data;

            // 1. Get admission
            const soap = await this.SoapRepository.findOne({
                where: { id: soap_id, patient_id, admission_status: "ADMITTED", state: "open" }
            });
            if (!soap) {
                return {
                    status: false,
                    message: "No active shift",
                    data: [],
                    error_message: "NO_ACTIVE_SHIFT",
                    error_code: "NO_ACTIVE_SHIFT"
                };
            }

            // 2. Get shift definitions
            const rows = await this.ShiftRepository.find({ where: { health_clinic_id, location_id } });
            if (!rows || rows.length === 0) {
                return {
                    status: false,
                    message: "No shift definitions",
                    data: [],
                    error_message: "NO_SHIFT_DEFINITION",
                    error_code: "NO_SHIFT_DEFINITION"
                };
            }

            // 3. Normalize shift times
            const defs = rows
                .map(r => ({ start: String(r.start_time), end: String(r.end_time) }))
                .sort((a, b) => {
                    const A = parseDbTimeToHM(a.start), B = parseDbTimeToHM(b.start);
                    return A.h === B.h ? A.m - B.m : A.h - B.h;
                });

            // 4. Admission + now
            const admissionIST = moment.tz(soap.created_at, TZ).startOf("minute");
            const nowIST = moment.tz(TZ).startOf("minute");

            // 5. Collect history + current + next
            const out: SlotDTO[] = [];
            let day = admissionIST.clone().startOf("day");
            let currentAdded = false;

            for (let guard = 0; guard < 730; guard++) {
                const wins = buildDailyWindows(day, defs);

                for (let i = 0; i < wins.length; i++) {
                    const w = wins[i];

                    // Skip shifts that ended before admission
                    if (w.end.isSameOrBefore(admissionIST)) continue;

                    // Past shift (before now)
                    if (w.end.isSameOrBefore(nowIST)) {
                        out.push({
                            start_time: formatShiftTime(w.start),
                            end_time: formatShiftTime(w.end.clone().subtract(1, "minute")),
                            dis_time: `${moment(w.start).format("DD-MMM-YYYY | hh:mm a")} to ${moment(w.end).format("DD-MMM-YYYY | hh:mm a")}`,
                            is_current: false
                        });
                        continue;
                    }

                    // Current shift
                    if (nowIST.isBetween(w.start, w.end, undefined, "[)")) {
                        out.push({
                            start_time: formatShiftTime(w.start),
                            end_time: formatShiftTime(w.end.clone().subtract(1, "minute")),
                            dis_time: `${moment(w.start).format("DD-MMM-YYYY | hh:mm a")} to ${moment(w.end).format("DD-MMM-YYYY | hh:mm a")}`,
                            is_current: true
                        });
                        currentAdded = true;

                        // Add NEXT shift
                        if (i + 1 < wins.length) {
                            const nxt = wins[i + 1];
                            out.push({
                                start_time: formatShiftTime(nxt.start),
                                end_time: formatShiftTime(nxt.end.clone().subtract(1, "minute")),
                                dis_time: `${moment(nxt.start).format("DD-MMM-YYYY | hh:mm a")} to ${moment(nxt.end).format("DD-MMM-YYYY | hh:mm a")}`,
                                is_current: false
                            });
                        } else {
                            const nextDayWins = buildDailyWindows(day.clone().add(1, "day"), defs);
                            if (nextDayWins.length) {
                                const nxt = nextDayWins[0];
                                out.push({
                                    start_time: formatShiftTime(nxt.start),
                                    end_time: formatShiftTime(nxt.end.clone().subtract(1, "minute")),
                                    dis_time: `${moment(nxt.start).format("DD-MMM-YYYY | hh:mm a")} to ${moment(nxt.end).format("DD-MMM-YYYY | hh:mm a")}`,
                                    is_current: false
                                });
                            }
                        }

                        // Done: return full history + current + next
                        return {
                            status: true,
                            message: "User shift fetched successfully",
                            data: out,
                            error_message: "",
                            error_code: ""
                        };
                    }

                    // Future shift, stop scanning this day
                    if (w.start.isAfter(nowIST)) break;
                }

                day.add(1, "day");
                if (day.isAfter(nowIST, "day")) break;
            }

            // Fallback: only past shifts
            return {
                status: true,
                message: "User shift fetched successfully",
                data: out,
                error_message: "",
                error_code: ""
            };

        } catch (error: any) {
            Helper.sendErrorReport({
                error,
                module: "userShiftOLD",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Failed to get user shift",
                data: [],
                error_message: error?.message ?? "Unknown error",
                error_code: "USER_SHIFT_ERROR"
            };
        }
    }

    async userShiftOLD22(data: {
        soap_id: number;
        patient_id: number;
        health_clinic_id: number;
        location_id: number;
    }) {
        try {
            const { soap_id, patient_id, health_clinic_id, location_id } = data;


            // 1) Admission check
            const soap = await this.SoapRepository.findOne({
                where: { id: soap_id, patient_id, admission_status: "ADMITTED", state: "open" },
            });
            if (!soap) {
                return {
                    status: false,
                    message: "No active shift",
                    data: [],
                    error_message: "NO_ACTIVE_SHIFT",
                    error_code: "NO_ACTIVE_SHIFT",
                };
            }

            const nowIST = moment.tz(TZ).startOf("minute");
            const todayStartIST = nowIST.clone().startOf("day");
            const todayEnd1159IST = todayStartIST.clone().hour(23).minute(59).second(0).millisecond(0);
            const admissionIST = moment.tz(soap.created_at, TZ).startOf("minute");

            // 4) Shift definitions (moved up because we need them to compute boundaries)
            const rows = await this.ShiftRepository.find({ where: { health_clinic_id, location_id } });
            if (!rows || rows.length === 0) {
                return {
                    status: false,
                    message: "No shift definitions",
                    data: [],
                    error_message: "NO_SHIFT_DEFINITION",
                    error_code: "NO_SHIFT_DEFINITION",
                };
            }
            const defs: ShiftDef[] = rows
                .map(r => ({ start: String(r.start_time), end: String(r.end_time) }))
                .sort((a, b) => {
                    const A = parseDbTimeToHM(a.start), B = parseDbTimeToHM(b.start);
                    return A.h === B.h ? A.m - B.m : A.h - B.h;
                });

            // 2) Get latest task (ensure scheduled_at is not null)
            const lastTask = await this.TasksRepository.createQueryBuilder("task")
                .select("task.scheduled_at", "scheduled_at")
                .where("task.soap_id = :soapId", { soapId: soap_id })
                .andWhere("task.scheduled_at IS NOT NULL")
                .orderBy("task.scheduled_at", "DESC")
                .limit(1)
                .getRawOne<{ scheduled_at: string | Date } | null>();

            // 3) Decide end boundary
            let endBoundaryIST = nowIST.clone();

            if (lastTask?.scheduled_at) {
                // Take only the DATE from scheduled_at
                const lastTaskIST = moment.tz(lastTask.scheduled_at, TZ).startOf("minute");
                const lastTaskDateStart = lastTaskIST.clone().startOf("day");

                if (lastTaskDateStart.isBefore(todayStartIST)) {
                    // Past date → end at that PAST DATE's last shift end
                    const lastShiftEndPast = getLastShiftEndForDay(lastTaskDateStart, defs);
                    endBoundaryIST = lastShiftEndPast.clone();
                    // But never go beyond today 23:59
                    if (endBoundaryIST.isAfter(todayEnd1159IST)) {
                        endBoundaryIST = todayEnd1159IST.clone();
                    }
                } else if (lastTaskDateStart.isSame(todayStartIST, "day")) {
                    // Today → up to now
                    endBoundaryIST = nowIST.clone();
                } else {
                    // Future date → end at that FUTURE DATE's last shift end
                    const lastShiftEndFuture = getLastShiftEndForDay(lastTaskDateStart, defs);
                    endBoundaryIST = lastShiftEndFuture.clone();
                }
            }

            const rangeStart = admissionIST.clone();
            if (!endBoundaryIST.isAfter(rangeStart)) {
                return {
                    status: true,
                    message: "User shift fetched successfully",
                    data: [],
                    error_message: "",
                    error_code: "",
                };
            }

            // 5) Build from admission → endBoundary (span multiple days)
            const out: SlotDTO[] = [];
            let dayCursor = rangeStart.clone().startOf("day");
            const lastDay = endBoundaryIST.clone().startOf("day");

            for (let guard = 0; guard < 3000; guard++) {
                const wins = buildDailyWindows(dayCursor, defs);

                for (const w of wins) {
                    if (w.end.isSameOrBefore(rangeStart)) continue;
                    if (w.start.isSameOrAfter(endBoundaryIST)) break;

                    const clippedStart = w.start.isBefore(rangeStart) ? rangeStart.clone() : w.start.clone();

                    // Keep internal range half-closed by subtracting 1 minute,
                    // but for display we will use the real window end (or endBoundary)
                    const unclippedEnd = w.end.clone().subtract(1, "minute");
                    const clippedEnd = moment.min(unclippedEnd, endBoundaryIST.clone());

                    // For display: show exact shift/window end (no "-1 minute")
                    const displayEnd = moment.min(w.end.clone(), endBoundaryIST.clone());

                    if (clippedStart.isAfter(clippedEnd)) continue;

                    out.push({
                        start_time: formatShiftTime(clippedStart),
                        end_time: formatShiftTime(clippedEnd),
                        dis_time: `${clippedStart.format("DD-MMM-YYYY | hh:mm a")} to ${displayEnd.format("DD-MMM-YYYY | hh:mm a")}`,
                        is_current: nowIST.isBetween(w.start, w.end, undefined, "[)"),
                    });
                }

                if (dayCursor.isSameOrAfter(lastDay, "day")) break;
                dayCursor.add(1, "day");
            }

            return {
                status: true,
                message: "User shift fetched successfully",
                data: out,
                error_message: "",
                error_code: "",
            };
        } catch (error: any) {
            Helper.sendErrorReport({
                error,
                module: "userShiftOLD22",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Failed to get user shift",
                data: [],
                error_message: error?.message ?? "Unknown error",
                error_code: "USER_SHIFT_ERROR",
            };
        }
    }

    async userShift(data: {
        soap_id: number;
        patient_id: number;
        health_clinic_id: number;
        location_id: number;
    }) {
        try {
            const { soap_id, patient_id, health_clinic_id, location_id } = data;

            // 1) Admission check
            const soap = await this.SoapRepository.findOne({
                where: { id: soap_id, patient_id, admission_status: "ADMITTED", state: "open" },
            });
            if (!soap) {
                return {
                    status: false,
                    message: "No active shift",
                    data: [],
                    error_message: "NO_ACTIVE_SHIFT",
                    error_code: "NO_ACTIVE_SHIFT",
                };
            }

            const nowIST = moment.tz(TZ).startOf("minute");
            const todayStartIST = nowIST.clone().startOf("day");
            const admissionIST = moment.tz(soap.created_at, TZ).startOf("minute");

            // 2) Shift definitions from DB (dedup + sort by start)
            const rows = await this.ShiftRepository.find({ where: { health_clinic_id, location_id, status: true } });
            if (!rows || rows.length === 0) {
                return {
                    status: false,
                    message: "No shift definitions",
                    data: [],
                    error_message: "NO_SHIFT_DEFINITION",
                    error_code: "NO_SHIFT_DEFINITION",
                };
            }


            // Deduplicate exact start|end pairs to avoid duplicate windows
            const uniq = new Map<string, ShiftDef>();
            for (const r of rows) {
                const s = String(r.start_time);
                const e = String(r.end_time);
                const key = `${s}|${e}`;
                if (!uniq.has(key)) uniq.set(key, { start: s, end: e });
            }

            const defs: ShiftDef[] = Array.from(uniq.values()).sort((a, b) => {
                const A = parseDbTimeToHM(a.start);
                const B = parseDbTimeToHM(b.start);
                return A.h === B.h ? A.m - B.m : A.h - B.h;
            });

            // Helper: get last shift end for a given day purely from repo-backed windows
            const getLastShiftEndForDayStrict = (dayStart: moment.Moment) => {
                const wins = buildDailyWindows(dayStart, defs);
                if (!wins || wins.length === 0) {
                    throw new Error("No shift windows for the requested day");
                }
                return wins[wins.length - 1].end.clone();
            };

            // 3) Latest task (only those with scheduled_at)
            const lastTask = await this.TasksRepository.createQueryBuilder("task")
                .select("task.scheduled_at", "scheduled_at")
                .where("task.soap_id = :soapId", { soapId: soap_id })
                .andWhere("task.scheduled_at IS NOT NULL")
                .orderBy("task.scheduled_at", "DESC")
                .limit(1)
                .getRawOne<{ scheduled_at: string | Date } | null>();

            // 4) Decide end boundary — ALWAYS derived from ShiftRepository
            let endBoundaryIST: moment.Moment;
            if (lastTask?.scheduled_at) {
                const lastTaskIST = moment.tz(lastTask.scheduled_at, TZ).startOf("minute");
                const lastTaskDateStart = lastTaskIST.clone().startOf("day");

                if (lastTaskDateStart.isBefore(todayStartIST)) {
                    // Past date → cap at that past day’s last shift end
                    endBoundaryIST = getLastShiftEndForDayStrict(lastTaskDateStart);
                } else if (lastTaskDateStart.isSame(todayStartIST, "day")) {
                    // Today → cap at **today’s last shift end**, not "now"
                    endBoundaryIST = getLastShiftEndForDayStrict(todayStartIST);
                } else {
                    // Future date → that future day’s last shift end
                    endBoundaryIST = getLastShiftEndForDayStrict(lastTaskDateStart);
                }
            } else {
                // No tasks → default to today’s last shift end
                endBoundaryIST = getLastShiftEndForDayStrict(todayStartIST);
            }

            // Guard: if nothing to span
            const rangeStart = admissionIST.clone();
            if (!endBoundaryIST.isAfter(rangeStart)) {
                return {
                    status: true,
                    message: "User shift fetched successfully",
                    data: [],
                    error_message: "",
                    error_code: "",
                };
            }

            // 5) Build windows from admission → endBoundary (may span multiple days)
            const out: SlotDTO[] = [];
            let dayCursor = rangeStart.clone().startOf("day");
            const lastDay = endBoundaryIST.clone().startOf("day");

            for (let guard = 0; guard < 3000; guard++) {
                let wins: { start: moment.Moment; end: moment.Moment }[] = [];
                try {
                    wins = buildDailyWindows(dayCursor, defs);
                } catch (e) {
                    // If a particular day has no defs/windows, skip it safely
                    wins = [];
                }
                const seen = new Set<string>();
                for (const w of wins) {
                    if (w.end.isSameOrBefore(rangeStart)) continue;
                    if (w.start.isSameOrAfter(endBoundaryIST)) break;

                    const clippedStart = w.start.isBefore(rangeStart) ? rangeStart.clone() : w.start.clone();

                    // Keep half-closed internal range by subtracting 1 minute
                    const unclippedEnd = w.end.clone().subtract(1, "minute");
                    const clippedEnd = moment.min(unclippedEnd, endBoundaryIST.clone());

                    // Display end uses the true window end (or endBoundary), no -1 minute
                    const displayEnd = moment.min(w.end.clone(), endBoundaryIST.clone());

                    if (clippedStart.isAfter(clippedEnd)) continue;
                    const key = `${clippedStart.toISOString()}|${displayEnd.toISOString()}`;
                    if (seen.has(key)) {
                        continue; // skip duplicate slot (e.g., cross-midnight emitted twice)
                    }
                    seen.add(key);
                    out.push({
                        start_time: formatShiftTime(clippedStart),
                        end_time: formatShiftTime(clippedEnd), // internal half-closed end
                        dis_time: `${clippedStart.format("DD-MMM-YYYY | hh:mm a")} to ${displayEnd.format("DD-MMM-YYYY | hh:mm a")}`,
                        is_current: nowIST.isBetween(w.start, w.end, undefined, "[)"),
                    });
                }

                if (dayCursor.isSameOrAfter(lastDay, "day")) break;
                dayCursor.add(1, "day");
            }

            return {
                status: true,
                message: "User shift fetched successfully",
                data: out,
                error_message: "",
                error_code: "",
            };
        } catch (error: any) {
            Helper.sendErrorReport({
                error,
                module: "userShift",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Failed to get user shift",
                data: [],
                error_message: error?.message ?? "Unknown error",
                error_code: "USER_SHIFT_ERROR",
            };
        }
    }






    async nurseShiftList(data: { health_clinic_id?: number; location_id?: number, ward_id: number }) {
        try {
            const { health_clinic_id, location_id, ward_id } = data;
            let startIST
            let ifpatientNotExist = false
            // 1. Get shift definitions

            const rows = await this.ShiftRepository.find({ where: { health_clinic_id, location_id, status: true } });
            if (!rows || rows.length === 0) {
                return {
                    status: false,
                    message: "No shift definitions",
                    data: [],
                    error_message: "NO_SHIFT_DEFINITION",
                    error_code: "NO_SHIFT_DEFINITION"
                };
            }

            const firstAdmitRecord = await this.AdtRecordRepository.findOne({
                where: { ward_id, adt_type: "ADMIT" },
                order: { created_at: "ASC" },
            });
            if (!firstAdmitRecord) {
                startIST = moment().tz("Asia/Kolkata").startOf("day");
                ifpatientNotExist = true
            }


            // 2. Normalize & order by start time-of-day
            const defs = rows
                .map(r => ({ start: String(r.start_time), end: String(r.end_time) }))
                .sort((a, b) => {
                    const A = parseDbTimeToHM(a.start), B = parseDbTimeToHM(b.start);
                    return A.h === B.h ? A.m - B.m : A.h - B.h;
                });

            // 3. Define date range (last 10 days → today)
            const nowIST = moment.tz(TZ).startOf("minute");
            // const startIST = nowIST.clone().subtract(10, "days").startOf("day");
            startIST = moment(firstAdmitRecord?.created_at)
            const endIST = nowIST.clone().endOf("day");

            // 4. Collect all shifts
            const out: SlotDTO[] = [];
            let day = startIST.clone();

            for (let guard = 0; guard < 360; guard++) {
                if (day.isAfter(endIST, "day")) break;

                const wins = buildDailyWindows(day, defs);

                for (let i = 0; i < wins.length; i++) {
                    const w = wins[i];

                    // Skip if out of range
                    if (w.end.isSameOrBefore(startIST)) continue;
                    if (w.start.isAfter(endIST)) continue;

                    // Current window?
                    const isCurrent = nowIST.isBetween(w.start, w.end, undefined, "[)");

                    out.push({
                        start_time: formatShiftTime(w.start),
                        end_time: formatShiftTime(w.end.clone().subtract(1, "minute")),
                        dis_time: `${moment(w.start).format("DD-MMM-YYYY | hh:mm a")} to ${moment(w.end).format("DD-MMM-YYYY | hh:mm a")}`,
                        is_current: isCurrent
                    });
                }

                day.add(1, "day"); // next day
            }

            let currentShift

            if (ifpatientNotExist) {
                currentShift = out.filter(item => item.is_current === true);
            } else {
                currentShift = out
            }

            return {
                status: true,
                message: "Nurse shift history fetched successfully",
                data: currentShift,
                error_message: "",
                error_code: ""
            };

        } catch (error: any) {
            Helper.sendErrorReport({
                error,
                module: "nurseShiftList",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: false,
                message: "Failed to get nurse shift history",
                data: [],
                error_message: error?.message ?? "Unknown error",
                error_code: "NURSE_SHIFT_HISTORY_ERROR"
            };
        }
    }






    async saveAdministratedTime(data: any) {
        try {
            const {
                administered_time,
                administered_notes,
                task_id,
                status,
                tsk_typ,
                prescription_medicines_id,
                clinic_id
            } = data;
            const toleranceMinutes = 30;

            // Find the task



            const MINS_TO_ADM_LATE = await this.getClinicSettings(clinic_id, 'MINS_TO_ADM_LATE')// min time
            const MINS_TO_SHOW_LATE = await this.getClinicSettings(clinic_id, 'MINS_TO_SHOW_LATE')// max time
            const min = Number(MINS_TO_ADM_LATE.value)
            const max = Number(MINS_TO_SHOW_LATE.value)

            const taskRecord = await this.TasksRepository.findOne({ where: { id: task_id } });
            if (!taskRecord) {
                return {
                    status: "false",
                    message: "Task does not exist",
                    data: {},
                    error_message: "Task not found",
                    error_code: "TASK_NOT_FOUND",
                };
            }
            const normalizedAdministeredTime = administered_time
                ? Helper.formatAsConsistentDate(administered_time)
                : null;
            const scheduled_at = Helper.formatAsConsistentDate(administered_time)

            //  Update the task
            const pm_details = await this.PrescribedMedicineRepo.findOne({ where: { id: prescription_medicines_id } })
            if (!pm_details) {
                return {
                    status: "false",
                    message: "Prescribed Medicine id does not exist",
                    data: {},
                    error_message: "Prescribed Medicine id does not exist",
                    error_code: "save_administated_time",
                };
            }
            if (pm_details.is_task_edited === 'yes') {
                await this.PrescribedMedicineRepo.update({ id: prescription_medicines_id }, { is_task_edited: 'stop' })
            }

            if (tsk_typ === "Rx-PRN") {
                await this.TasksRepository.update(
                    { id: task_id },
                    {
                        administered_time: normalizedAdministeredTime ?? undefined,
                        scheduled_at,
                        notes: administered_notes,
                        status: await Helper.getTaskStatus(taskRecord.scheduled_at, normalizedAdministeredTime, min, max, status)
                    }
                );
            } else {
                await this.TasksRepository.update(
                    { id: task_id },
                    {
                        administered_time: normalizedAdministeredTime ?? undefined,
                        notes: administered_notes,
                        status: await Helper.getTaskStatus(taskRecord.scheduled_at, normalizedAdministeredTime, min, max, status)
                    }
                );
            }
            return {
                status: "true",
                message: "Administered time saved successfully",

                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "saveAdministratedTime",
                project: "ipd",
                service: "PatientService",
            });

            return {
                status: "false",
                message: "Failed to save administered time",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "SAVE_ADMINISTERED_TIME_ERROR",
            };
        }
    }

    async stopMedicine(data: any) {
        try {
            const { soap_id, medicine_id, notes, prescription_medicines_id } = data;

            const pm_details = await this.PrescribedMedicineRepo.findOne({ where: { id: prescription_medicines_id } })
            if (!pm_details) {
                return {
                    status: "false",
                    message: "Prescribed Medicine id does not exist",
                    data: {},
                    error_message: "Prescribed Medicine id does not exist",
                    error_code: "save_administated_time",
                };
            }
            if (pm_details) {
                await this.PrescribedMedicineRepo.update({ id: prescription_medicines_id }, { is_acknowledged: 'stop', is_task_edited: 'stopped' })
            }


            const taskRecord = await this.TasksRepository.find({
                where: {
                    soap_id: soap_id,
                    complete_medicine_id: medicine_id,
                }
            });

            if (!taskRecord || taskRecord.length === 0) {
                return {
                    status: "false",
                    message: "Task does not exist",
                    data: {},
                    error_message: "Task not found",
                    error_code: "TASK_NOT_FOUND",
                };
            }

            for (const x of taskRecord) {
                if (x.status === null && x.voided === false) {
                    await this.TasksRepository.update(
                        { id: x.id },
                        { status: 'stop', notes }
                    );
                }
            }

            return {
                status: "true",
                message: "All future tasks stopped successfully",
                data: {},
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "stopMedicine",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to stop medicine tasks",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "STOP_MEDICINE_ERROR",
            };
        }
    }






    async getNonMedicationTaskTypes() {
        try {

            const redis_data = await this.redisProxy.getRedisValue("nonMedicationTaskTypes");
            const key = "nonMedicationTaskTypes"
            if (redis_data) {
                return {
                    status: "true",
                    message: "Non-medication task types fetched successfully",
                    data: redis_data,
                    error_message: "",
                    error_code: "",
                }
            }

            const types = await this.NonMedicationTaskTypeRepo.find({
                order: { value: "ASC" },
            });
            await this.redisProxy.saveRedisCreateValue(key, types, this.env);


            return {
                status: "true",
                message: "Non-medication task types fetched successfully",
                data: types,
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getNonMedicationTaskTypes",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch non-medication task types",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_NON_MED_TASK_TYPE_ERROR",
            };
        }
    }

    async getThemedicId(soap_id: any) {
        try {
            const types = await this.SoapRepository.findOne({ where: { id: soap_id } });
            if (!types) {
                return {
                    status: "false",
                    message: "medic id not found",
                    data: "getThemedicId",
                }
            }

            return {
                status: "true",
                message: "medic id fetch successfully",
                data: { medic_id: types.medic_id },
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getThemedicId",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch non-medication task types",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_NON_MED_TASK_TYPE_ERROR",
            };
        }
    }


    async systemGeneratedTask(data: any) {
        const current_date = moment().toDate();

        try {
            const { soap_id, medic_id, patient_id, adt_code, notes, location_id } = data;

            // 1. Fetch ADT records
            const adtRecordData = await this.AstTaskRepo.createQueryBuilder("adt")
                .select(["adt.name", "adt.adt_code"])
                .where("adt.adt_code = :adt_code", { adt_code })
                .andWhere("adt.location_id = :location_id", { location_id })
                .getRawMany();
            if (!adtRecordData?.length) {
                return {
                    status: "false",
                    message: "No ADT records found",
                    data: {},
                };
            }
            // const Medic_data = await this.medicRepo.findOne({ where: { id: medic_id } });
            // if (!Medic_data) {
            //     return {
            //         status: "false",
            //         message: "Medics id not found",
            //         data: {},
            //         error_message: "Medics id not found",
            //         error_code: "save drug chart",
            //     };
            // }

            // const medic_name = `${Medic_data.first_name} ${Medic_data.last_name}`;
            // 2. Map ADT records into Task entities
            const taskRecords = adtRecordData.map((record) =>
                this.TasksRepository.create({
                    patient_id,
                    soap_id,
                    medic_id,
                    notes,
                    scheduled_at: current_date,
                    category: "non-medication",
                    task_name: record.adt_name ?? record.adt_name,
                    // created_by: medic_name
                })
            );
            // 3. Bulk insert into Tasks table
            const savedTasks = await this.TasksRepository.save(taskRecords);
            return {
                status: "true",
                message: "Tasks generated successfully",

            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "systemGeneratedTask",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed create system task",
                data: {},
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "CREATE_SYSTEM_TASK",
            };
        }
    }

    async getMedicationStatusList() {
        try {

            const key = "medicationStatusList"
            const redis_data = await this.redisProxy.getRedisValue("medicationStatusList");
            if (redis_data) {
                return {
                    status: "true",
                    message: "Medication status list fetched successfully",
                    data: redis_data,
                    error_message: "",
                    error_code: "",
                }
            }


            const types = await this.MedicationStatusListrepo.find({
                order: { value: "ASC" },
            });
            await this.redisProxy.saveRedisCreateValue(key, types, this.env);

            return {
                status: "true",
                message: "Medication status list fetched successfully",
                data: types,
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getMedicationStatusList",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch medication status list",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_MEDICATION_STATUS_LIST_ERROR",
            };
        }
    }


    async getEmerDetails(data: any) {
        try {
            const { location_id, medic_id, pt_nm } = data
            // Step 1: Get medic_id list for this location
            const medic_id_list = await this.MedicClinicLocationRepo.createQueryBuilder('loc')
                .select('loc.medic_id', 'medic_id')
                .where('loc.clinic_location_id = :location_id', { location_id })
                .getRawMany();

            if (!medic_id_list || medic_id_list.length === 0) {
                return {
                    status: "false",
                    message: "No medic IDs found for the given location",
                    data: [],
                    error_message: "",
                    error_code: "NO_MEDIC_FOUND",
                };
            }

            // Extract medic_id values into array
            const medicIds = medic_id_list.map((row: any) => row.medic_id);

            // Step 2: Fetch prescribed medicines where status = false
            const prescribedMedsQuery = this.PrescribedMedicineRepo
                .createQueryBuilder('pm')
                .leftJoin('tasks', 'ts', 'pm.id = ts.prescription_medicines_id')
                .leftJoin('patients', 'pt', 'pm.patient_id = pt.id')
                .select([
                    'pm.id AS id',
                    'pm.name AS name',
                    'pm.created_at AS created_at',
                    'pm.rx_flag AS rx_flag',
                    'pm.patient_id AS patient_id',
                    'pm.is_acknowledged AS is_acknowledged',
                    'ts.notes AS notes',
                    'ts.created_by AS nurse_name',
                    'pt.full_name AS patient_name',
                ])
                .where('pm.medic_id IN (:...medicIds)', { medicIds })
                .andWhere('pm.rx_flag = :rxFlag', { rxFlag: 2 })
                .andWhere('pm.is_acknowledged = :ack', { ack: 'no' })
                .andWhere('pm.medic_id = :medic_id', { medic_id });

            if (pt_nm !== undefined && pt_nm !== null && pt_nm !== '') {
                prescribedMedsQuery.andWhere('pt.full_name ILIKE :pt_nm', {
                    pt_nm: `%${pt_nm}%`,
                });
            }

            const prescribedMedsList = await prescribedMedsQuery.getRawMany();

            // Step 3: Return response
            const enrichedMeds = [];
            for (const med of prescribedMedsList) {
                const patientDetails = await this.getThePatientDetails(med.patient_id); // 👈 use patient_id, not med.id
                enrichedMeds.push({
                    ...med,
                    created_at: Helper.formatUtcDateTime(med.created_at.toISOString(), "date"),
                    patientData: patientDetails.patient_details || null, // attach safely
                });
            }

            return {
                status: "true",
                message: "Prescribed medicines fetched successfully",
                data: enrichedMeds,
                error_message: "",
                error_code: "",
            };

        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getEmerDetails",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to fetch prescribed medicines",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "GET_PRESCRIBED_MEDICINE_ERROR",
            };
        }
    }

    async saveEmerDetails(data: any) {
        try {
            const { is_acknowledged, prescription_med_id, notes } = data;

            await this.PrescribedMedicineRepo.update({ id: prescription_med_id }, { is_acknowledged });

            return {
                status: "true",
                message: "Acknowledged successfully",
                data: {},
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "saveEmerDetails",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to acknowledge prescription",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "ACKNOWLEDGE_ERROR",
            };
        }
    }

    // async getClinicSettings(clinicId: any, smcode: any) {
    //     const settingDetail = await this.SettingsRepo.findOne({
    //         where: {
    //             clinic_id: clinicId,
    //             smcode: smcode,
    //         },
    //         select: ['smcode', 'smid', 'value'],
    //     });

    //     return { ...settingDetail }
    // }

    async getClinicSettings(clinicId: any, smcode: any) {
       
        const clinicSetting = await this.SettingsRepo.findOne({
            where: {
                clinic_id: clinicId,
                smcode: smcode,
            },
            select: ['smcode', 'smid', 'value'],
        });

        if (
            clinicSetting &&
            clinicSetting.value !== null &&
            clinicSetting.value !== undefined &&
            clinicSetting.value !== ''
        ) {
            return clinicSetting;
        }

        const globalSetting = await this.GlobalSettingsRepo.findOne({
            where: {
                code: smcode,
            },
            select: ['code', 'value'],
        });

        if (globalSetting) {
            return {
                smcode: globalSetting.code,
                value: globalSetting.value,
                smid: null,
            };
        }

        return {
            smcode,
            value: null,
            smid: null,
        };
    }


    async getPrescribedMedicineId(data: { id_array: (number | string)[] }) {
        try {
            const { id_array } = data;

            if (!id_array || id_array.length === 0) {
                return {
                    status: "false",
                    message: "No medicine IDs provided",
                    data: [],
                    error_message: "Empty input",
                    error_code: "NO_IDS",
                };
            }

            // Convert all IDs to numbers (if they are strings)
            const numericIds = id_array.map((id) => Number(id)).filter((id) => !isNaN(id));

            if (numericIds.length === 0) {
                return {
                    status: "false",
                    message: "Invalid medicine IDs",
                    data: [],
                    error_message: "IDs could not be converted to numbers",
                    error_code: "INVALID_IDS",
                };
            }

            // Run updates in parallel
            await Promise.all(
                numericIds.map((id) =>
                    this.PrescribedMedicineRepo.update({ id }, { is_save: true })
                )
            );

            return {
                status: "true",
                message: "prescribed medicine updated successfully",
                data: { updated_ids: numericIds },
                error_message: "",
                error_code: "",
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getPrescribedMedicineId",
                project: "ipd",
                service: "PatientService",
            });
            return {
                status: "false",
                message: "Failed to update prescription",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "PRESCRIPTION_ERROR",
            };
        }
    }

    async getTheNewTreatmentPharmacy(prescription_id: number) {
        try {
            const rawData = await this.PrescribedMedicineRepo
                .createQueryBuilder('pm')
                .leftJoin('medics', 'md', 'pm.medic_id = md.id')
                .leftJoin('posologies', 'pos', 'pos.id = pm.posology_id')
                .select([
                    'pm.dosage AS dosage',
                    'pm.name AS name',
                    'pos.description AS frequency',
                    'pm.no_of_days AS duration',
                    'pm.prescribed_at AS prescribed_at'
                ])
                .where('pm.prescription_id = :prescriptionId', { prescriptionId: prescription_id })
                .andWhere('pm.deleted_at IS NULL')
                .andWhere('pm.is_despense = :despense', { despense: 'no' })
                .andWhere('pm.is_issued = :issued', { issued: false })
                .orderBy('pm.id', 'ASC')
                .getRawMany();

            const formattedData = rawData.map((row: any) => ({ ...row, prescribed_at: row.prescribed_at ? Helper.formatUtcDateTime(row.prescribed_at, 'date') : null }));

            return { status: true, data: formattedData };

        } catch (error) {
            Helper.sendErrorReport({ error, module: "getTheNewTreatmentPharmacy", project: "ipd", service: "PatientService" });

            return { status: false, message: "Internal server error", data: [] };
        }
    }


    async getNewTreatment(prescriptionId: string) {
        try {
            const id = Number(prescriptionId);

            const res = await this.getTheNewTreatmentPharmacy(id);

            if (!res?.data || res.data.length === 0) {
                return {
                    status: "true",
                    message: "No new treatment found",
                    data: [],
                };
            }

            return {
                status: "true",
                message: "New treatment fetched successfully",
                data: res.data,
            };
        } catch (error) {
            Helper.sendErrorReport({
                error,
                module: "getNewTreatment",
                project: "ipd",
                service: "PatientService",
            });

            return {
                status: "false",
                message: "Failed to fetch new treatment",
                data: [],
                error_message:
                    error instanceof Error ? error.message : "Unknown error",
                error_code: "NEW_TREATMENT_FETCH_ERROR",
            };
        }
    }


    async getAdmittedPatientDetails(payload: { prescription_id: number, branch_id: number }) {
        try {
            const { prescription_id } = payload;

            const rows = await this.PrescribedMedicineRepo
                .createQueryBuilder("pm")
                .leftJoin("complete_medicines", "cm", "cm.medicine_id = pm.medicine_id AND cm.deleted_at IS NULL")
                .leftJoin("posologies", "pos", "pos.id = pm.posology_id")
                .leftJoin("items_master", "im", "im.medicine_id = cm.medicine_id")
                .leftJoin("inventory_levels", "il", "il.item_id = im.item_id")
                .leftJoin("item_location", "itl", "itl.item_id = im.item_id AND pm.deleted_at IS NULL")
                .leftJoin("pharmacy_locations", "pl", "pl.location_id = itl.location_id")
                .leftJoin("unit_of_measure", "uom", "im.sale_uom_id = uom.uom_id")
                .select([
                    "pm.id AS prescribed_medicine_id",
                    "pm.medicine_id AS medicine_id",
                    "pm.no_of_days AS no_of_days",
                    "pm.duration_unit AS duration_unit",
                    "pos.qty AS how_many",
                    "im.item_id AS item_id",
                    "cm.name AS item_name",
                    "im.batch_tracked AS btch_trkd",
                    "im.lot_tracked AS lot_trkd",
                    "pl.location_name AS ploc_nm",
                    "uom.name AS unit_nm",
                ])
                .addSelect(["il.current_stock_base_units AS current_stock_base_units"])
                .where("pm.prescription_id = :prescription_id", { prescription_id })
                .andWhere("pm.deleted_at IS NULL")
                .andWhere("pm.is_issued = :issued", { issued: false })
                .orderBy("pm.id", "ASC")
                .getRawMany();

            if (!rows.length)
                return { status: "false", message: "No items found", data: [] };

            const mergedItemsMap = rows.reduce((acc, row) => {
                const numberOfDays = row.no_of_days ?? 1;
                const qty = (row.how_many || 1) * numberOfDays;
                const item_id = row.item_id;

                if (!acc[item_id]) {
                    acc[item_id] = {
                        item_id,
                        item_name: row.item_name,
                        qty,
                        btch_trkd: row.btch_trkd,
                        lot_trkd: row.lot_trkd,
                        curr_stk: Number(row.current_stock_base_units) || 0,
                        ploc_nm: row.ploc_nm,
                        unit_nm: row.unit_nm,
                    };
                } else {
                    acc[item_id].curr_stk += Number(row.current_stock_base_units) || 0;
                }

                return acc;
            }, {} as Record<number, any>);

            const items = Object.values(mergedItemsMap);

            return {
                status: "true",
                message: "Items fetched successfully",
                data: items,
            };
        } catch (error) {
            this.LogError(error);
            return {
                status: "false",
                message: "Failed to fetch patient details",
                data: [],
                error_message: error instanceof Error ? error.message : "Unknown error",
                error_code: "PATIENT_DETAILS_FETCH_ERROR",
            };
        }
    }


    // async getAdmittedPatientDetails(payload: { prescription_id: number,branch_id:number }) {
    //     try {
    //         const { prescription_id,branch_id } = payload;

    //         const rows = await this.PrescribedMedicineRepo
    //             .createQueryBuilder("pm")
    //             .leftJoin("complete_medicines", "cm", "cm.medicine_id = pm.medicine_id AND cm.deleted_at IS NULL")
    //             .leftJoin("posologies", "pos", "pos.id = pm.posology_id")
    //             .leftJoin("items_master", "im", "im.medicine_id = cm.medicine_id")
    //             .leftJoin("inventory_levels", "il", "il.item_id = im.item_id")
    //             .select([
    //                 "pm.id AS prescribed_medicine_id",
    //                 "pm.medicine_id AS medicine_id",
    //                 "pm.no_of_days AS no_of_days",
    //                 "pm.duration_unit AS duration_unit",
    //                 "pos.qty AS how_many",
    //                 "im.item_id AS item_id",
    //                 "cm.name AS item_name",
    //                 "im.batch_tracked AS btch_trkd",
    //                 "im.lot_tracked AS lot_trkd",
    //             ])
    //             .addSelect(["il.current_stock_base_units AS current_stock_base_units"])
    //             .where("pm.prescription_id = :prescription_id", { prescription_id })
    //             .andWhere("il.branch_id = :branch_id", { branch_id })
    //             .andWhere("pm.deleted_at IS NULL")
    //             .orderBy("pm.id", "ASC")
    //             .getRawMany();

    //         if (!rows.length)
    //             return { status: "false", message: "No items found", data: [] };

    //         const mergedItemsMap = rows.reduce((acc, row) => {
    //             const numberOfDays = row.no_of_days ?? 1;
    //             const qty = (row.how_many || 1) * numberOfDays;
    //             const item_id = row.item_id;

    //             if (!acc[item_id]) {
    //                 acc[item_id] = {
    //                     item_id,
    //                     item_name: row.item_name,
    //                     qty,
    //                     btch_trkd: row.btch_trkd,
    //                     lot_trkd: row.lot_trkd,
    //                     curr_stk: Number(row.current_stock_base_units) || 0,
    //                 };
    //             } else {
    //                 acc[item_id].curr_stk += Number(row.current_stock_base_units) || 0;
    //             }

    //             return acc;
    //         }, {} as Record<number, any>);

    //         const items = Object.values(mergedItemsMap);

    //         return {
    //             status: "true",
    //             message: "Items fetched successfully",
    //             data: items,
    //         };
    //     } catch (error) {
    //         this.LogError(error);
    //         return {
    //             status: "false",
    //             message: "Failed to fetch patient details",
    //             data: [],
    //             error_message: error instanceof Error ? error.message : "Unknown error",
    //             error_code: "PATIENT_DETAILS_FETCH_ERROR",
    //         };
    //     }
    // }



    async calculateNumberOfDays(prescription: MedicinePrescription): Promise<number> {
        if (prescription.duration_unit === 'w') {
            prescription.no_of_days = Number(prescription.no_of_days) * 7;
        } else if (prescription.duration_unit === 'm') {
            prescription.no_of_days = Number(prescription.no_of_days) * 30;
        } else if (prescription.duration_unit === 'y') {
            prescription.no_of_days = Number(prescription.no_of_days) * 365;
        } else if (prescription.duration_unit === 'd') {
            prescription.no_of_days = Number(prescription.no_of_days) * 1;
        } else {
            prescription.no_of_days = 1;
        }
        return prescription.no_of_days;
    }


    private LogError(error: any) {
        console.error(error);
    }
}