# Chuka House Connect landlord workspace

Approved landlord accounts are routed to the landlord dashboard.

## Current capabilities
- Overview metrics for properties, available rooms, occupied rooms and open requests.
- Create multiple hostel listings with area, address, map link, nearby landmark, description, house rules and included utilities.
- Add room inventory while creating a property, including room number, type, rent, rent period, deposit and sharing capacity.
- Publish or hide a listing, edit its details, and delete it.
- Track rooms and update availability.
- View and update student requests, including WhatsApp follow-up.
- Configure landlord M-Pesa, bank and cash payment instructions.

## Publishing and access
Landlord approval is account-level. Once an application is approved, the landlord may publish their own properties without a second approval for each listing. Listing ownership and approved-account checks are enforced with Supabase row-level security.

## Database
The property workspace schema is in `supabase/migrations/202612260004_landlord_property_workspace.sql`.
