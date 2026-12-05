export type Channel = 'direct' | 'owner' | 'airbnb' | 'vrbo';
export type Property = {id:string;workspace_id:string;name:string;location:string;bedrooms:number;bathrooms:number;shared:boolean;color:string};
export type Reservation = {id:string;workspace_id:string;property_id:string;unit_id:string|null;guest_name:string;check_in:string;check_out:string;channel:Channel;status:'confirmed'|'cancelled';notes:string;feed_id:string|null;external_uid?:string|null};
export type Feed = {id:string;workspace_id:string;property_id:string;unit_id:string|null;channel:'airbnb'|'vrbo';label:string;url:string;export_token:string;enabled:boolean;archived_at?:string|null;last_success_at:string|null;last_attempt_at:string|null;error:string|null};
export type CalendarEvent = {uid:string;start:string;end:string;cancelled:boolean};
