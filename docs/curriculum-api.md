# Chuka Comrades Curriculum API

Base URL: `https://wswksoxfglrmgmzatmua.supabase.co/functions/v1/curriculum-api`

All requests require the `x-curriculum-key` header. Keep this integration key on trusted server-side systems only; never place it in a browser app or public repository.

## Read published curriculum

`GET /?faculty=Engineering&course=BSc%20Electrical%20and%20Electronics%20Engineering&year=3&semester=1`

Optional filters: `faculty`, `course`, `year` (1-6), `semester` (1-3). Omit filters to return all published catalogues.

## Sync / publish a curriculum

`POST /` with `Content-Type: application/json` and body:

```json
{
  "faculty": "Engineering",
  "course": "BSc Electrical and Electronics Engineering",
  "catalogue_version": "portal-list-2026-2027",
  "source_label": "Student portal registration list",
  "units": [
    {
      "year": 3,
      "semester": 1,
      "unit_code": "EENG 342",
      "unit_name": "Electrical Machines II",
      "sort_order": 1
    }
  ]
}
```

A successful sync upserts records and publishes the catalogue. Existing records not present in a later sync are not deleted automatically. Each request accepts 1-500 units. Duplicate unit codes within the same year/semester are rejected.

## Authentication and permissions

The API key is checked against a SHA-256 hash stored in `curriculum_integrations`. Integration records have independent `can_read`, `can_write`, and `is_active` controls. Sync events are recorded in `curriculum_sync_logs`.

## Initial imported dataset

The first published catalogue is Engineering / BSc Electrical and Electronics Engineering, sourced from the student portal lists supplied for initial import:
- Year 1 Semester 1: 10 units
- Year 1 Semester 2: 9 units
- Year 2 Semester 1: 7 units
- Year 2 Semester 2: 7 units
- Year 3 Semester 1: 8 units

Total: 41 units. The list is not yet a complete university-wide catalogue.
