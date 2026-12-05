import {optionalUuid,text} from './http';
export function contactInput(input:Record<string,unknown>,partial=false){
 const result:Record<string,unknown>={};
 const fields:[string,number,boolean][]=[['name',150,true],['company',150,false],['category',100,true],['phone',60,false],['email',250,false],['availability',200,false],['rate',100,false],['notes',2000,false]];
 for(const [field,max,required] of fields)if(!partial||input[field]!==undefined)result[field]=text(input[field]??'',field,max,required);
 if(!partial||input.property_id!==undefined)result.property_id=optionalUuid(input.property_id,'property');
 return result;
}
