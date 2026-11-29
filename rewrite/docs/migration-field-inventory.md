# Inventaris field sumber migrasi

Dihasilkan dari `prisma/schema.prisma` oleh `rewrite/migration/inventory_fields.py`; tidak membaca isi backup. Ini **inventaris sumber**, bukan pemetaan target per kolom atau bukti migrasi siap. Seluruh baris perlu dipetakan ke target/arsip, transformasi, validasi dan penerimaan sebelum migrasi final.

| Model | Tabel sumber | Kolom scalar dan tipe Prisma |
|---|---|---|
| `User` | `User` | `id (String)`, `name (String)`, `username (String)`, `password (String)`, `roleId (String)`, `mustChangeCredentials (Boolean)` |
| `Role` | `Role` | `id (String)`, `name (String)`, `canEdit (Boolean?)` |
| `Permission` | `Permission` | `id (String)`, `resource (String)`, `action (String)`, `name (String)`, `label (String?)` |
| `RolePermission` | `RolePermission` | `roleId (String)`, `permission_id (String)` |
| `UserPermission` | `UserPermission` | `userId (String)`, `permission_id (String)`, `allow (Boolean)` |
| `UserDormitory` | `UserDormitory` | `userId (String)`, `dormitory_id (String)` |
| `RoleDormitory` | `role_dormitory` | `roleId (String)`, `dormitory_id (String)` |
| `Student` | `Student` | `id (String)`, `nis (String)`, `id_anggota (String?)`, `name (String)`, `placeOfBirth (String)`, `dateOfBirth (DateTime)`, `address (String?)`, `fatherName (String?)`, `motherName (String?)`, `parrentPhone (String?)`, `gender (GenderType?)`, `dormitoryId (String?)`, `villageId (Int?)`, `districtId (Int?)`, `regencyId (Int?)`, `provinceId (Int?)`, `status (StudentStatus?)`, `exitDate (DateTime?)`, `exitReason (String?)`, `exitNotes (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)`, `formalClassId (String?)`, `dormitoryRoomId (String?)` |
| `Leadership` | `Leadership` | `id (String)`, `name (String)`, `description (String?)` |
| `TermLeadership` | `TermLeadership` | `id (String)`, `name (String)`, `startDate (DateTime)`, `endDate (DateTime)` |
| `PositionHistoryLeadership` | `PositionHistoryLeadership` | `id (String)`, `role (PositionRole)`, `notes (String?)`, `studentId (String)`, `leadershipId (String)`, `termLeadershipId (String)`, `createdAt (DateTime)` |
| `FormalClass` | `FormalClass` | `id (String)`, `name (String)` |
| `Teacher` | `Teacher` | `id (String)`, `name (String)`, `active (Boolean)`, `deletedAt (DateTime?)`, `createdAt (DateTime)`, `updatedAt (DateTime)`, `phoneWhatsapp (String?)`, `salaryGrade (SalaryGrade?)`, `substituteTeacherId (String?)`, `userId (String)` |
| `Dormitory` | `Dormitory` | `id (String)`, `name (String)`, `level (Int)`, `createdAt (DateTime)`, `updatedAt (DateTime)`, `gender (GenderType?)` |
| `DormitoryRoom` | `DormitoryRoom` | `id (String)`, `name (String)`, `dormitoryId (String)` |
| `DormitoryHistory` | `DormitoryHistory` | `id (String)`, `studentId (String)`, `dormitoryId (String)`, `startDate (DateTime)`, `endDate (DateTime?)`, `status (DormitoryStatus)`, `dormNameAtThatTime (String)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Track` | `Track` | `id (String)`, `name (String)`, `targetDays (Int)`, `createdAt (DateTime)`, `updatedAt (DateTime)`, `level (Int?)` |
| `Sks` | `Sks` | `id (String)`, `name (String)`, `trackId (String?)`, `passingGrade (Int?)`, `sksKey (String?)`, `validFrom (DateTime)`, `validTo (DateTime?)`, `deletedAt (DateTime?)` |
| `TestRegistration` | `TestRegistration` | `id (String)`, `studentId (String)`, `sksId (String)`, `scheduledAt (DateTime?)`, `status (RegistrationStatus)`, `createdAt (DateTime)`, `subjectId (String?)` |
| `Test` | `Test` | `id (String)`, `registrationId (String)`, `score (Float)`, `passed (Boolean)`, `attemptNumber (Int)`, `createdAt (DateTime)` |
| `Subject` | `Subject` | `id (String)`, `name (String)`, `trackId (String)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `TeacherDormitory` | `TeacherDormitory` | `teacherId (String)`, `dormitoryId (String)` |
| `DormitoryTrack` | `DormitoryTrack` | `dormitoryId (String)`, `trackId (String)`, `level (Int)` |
| `Class` | `Class` | `id (String)`, `name (String)`, `teacher (String)`, `trackId (String)`, `dormitoryId (String)`, `active (Boolean?)`, `teacherId (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `TeacherSubjectClass` | `TeacherSubjectClass` | `id (String)`, `teacherId (String)`, `subjectId (String)`, `classId (String)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `History` | `History` | `id (String)`, `studentId (String)`, `classId (String)`, `startDate (DateTime)`, `endDate (DateTime?)`, `status (HistoryStatus)`, `score (Int?)`, `classNameAtThatTime (String?)`, `classTeacherAtThatTime (String?)`, `dormNameAtThatTime (String?)`, `trackNameAtThatTime (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `ScheduleSlot` | `ScheduleSlot` | `id (String)`, `slot (Int)`, `startTime (String)`, `endTime (String)`, `dormitoryId (String)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `SubstitutionBatch` | `SubstitutionBatch` | `id (String)`, `dateKey (String)`, `scope (String)`, `reason (String?)`, `dormitoryId (String?)`, `dayOfWeek (Int?)`, `createdById (String?)`, `createdAt (DateTime)` |
| `ScheduleSubstitution` | `ScheduleSubstitution` | `id (String)`, `scheduleId (String)`, `scheduleSlotId (String)`, `date (DateTime)`, `dateKey (String)`, `substituteId (String)`, `reason (String?)`, `createdById (String?)`, `slotNumber (Int?)`, `slotStartTime (String?)`, `slotEndTime (String?)`, `batchId (String?)`, `mergeGroupId (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Schedule` | `Schedule` | `id (String)`, `classId (String)`, `subjectId (String)`, `teacherId (String)`, `scheduleSlotId (String)`, `dayOfWeek (Int)`, `active (Boolean)`, `validFrom (DateTime)`, `validTo (DateTime?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `SubstituteTeacherAttendance` | `SubstituteTeacherAttendance` | `id (String)`, `substituteId (String)`, `primaryId (String)`, `scheduleId (String)`, `date (DateTime)`, `dateKey (String)`, `status (AbsenceStatus)`, `note (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Absence` | `Absence` | `id (String)`, `studentId (String)`, `scheduleId (String)`, `date (DateTime)`, `absentDate (String)`, `status (AbsenceStatus)`, `autoFromPermit (Boolean)`, `note (String?)`, `filledByTeacherId (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Permit` | `Permit` | `id (String)`, `studentId (String)`, `startDate (DateTime)`, `endDate (DateTime?)`, `allowedSlots (Int[])`, `reason (String)`, `permitSTatus (Permittatus)`, `createdAt (DateTime)`, `updatedAt (DateTime)`, `createdByUserId (String)` |
| `TeacherAbsence` | `TeacherAbsence` | `id (String)`, `teacherId (String)`, `scheduleId (String)`, `date (DateTime)`, `dateKey (String)`, `status (AbsenceStatus)`, `note (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Province` | `Province` | `id (Int)`, `name (String)`, `code (String)` |
| `Regency` | `Regency` | `id (Int)`, `name (String)`, `label (String?)`, `type (String?)`, `code (String)`, `fullCode (String)`, `provinceId (Int)` |
| `District` | `District` | `id (Int)`, `name (String)`, `code (String)`, `fullCode (String)`, `regencyId (Int)` |
| `Village` | `Village` | `id (Int)`, `name (String)`, `code (String)`, `fullCode (String)`, `postalCode (String)`, `districtId (Int)` |
| `Recipient` | `Recipient` | `id (String)`, `name (String)`, `isActive (Boolean)`, `enableTelegram (Boolean)`, `telegramChatId (String?)`, `enableWhatsApp (Boolean)`, `whatsappPhone (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Period` | `Period` | `id (String)`, `name (String)`, `startsAt (DateTime?)`, `endsAt (DateTime?)`, `isActive (Boolean)`, `template (Json)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `Response` | `Response` | `id (String)`, `periodId (String)`, `studentId (String?)`, `answers (Json)`, `avgScore (Float?)`, `nps (Int?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `DaurohVideo` | `DaurohVideo` | `id (String)`, `studentId (String)`, `periodId (String)`, `videoType (DaurohVideoType)`, `sequence (Int)`, `driveFileId (String)`, `driveUrl (String)`, `fileName (String)`, `fileSize (Int?)`, `mimeType (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |
| `ShadowEvent` | `shadow_events` | `id (String)`, `event_type (String)`, `aggregate_type (String)`, `aggregate_id (String)`, `user_id (String)`, `occurred_at (DateTime)`, `payload (Json)`, `version (Int)`, `status (ShadowEventStatus)`, `attempts (Int)`, `last_error (String?)`, `processed_at (DateTime?)`, `created_at (DateTime)`, `updated_at (DateTime)` |
| `Holiday` | `Holiday` | `id (String)`, `name (String)`, `isRecurring (Boolean)`, `dayOfWeek (Int?)`, `startDate (DateTime?)`, `endDate (DateTime?)`, `scope (HolidayScope)`, `dormitoryId (String?)`, `trackId (String?)`, `classId (String?)`, `createdAt (DateTime)`, `updatedAt (DateTime)` |

Total: 44 model dan 321 field scalar. Relasi yang berbentuk objek Prisma tidak diulang sebagai kolom; kolom FK scalar tetap dicantumkan. Informasi tipe, enum, nullability dan kolom dalam dump harus divalidasi terhadap database aktual.
