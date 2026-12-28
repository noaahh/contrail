// Plain names for aircraft types and airlines, from the ICAO codes the feed carries.
// TYPES: ICAO type designator -> [short, full, family]. short follows an airline ("Swiss A220"),
// full stands alone ("Cessna 172"), family groups variants in the collection ("Airbus A320 family").
const T = (codes, short, full, family = full) => codes.split(' ').map((c) => [c, [short, full, family]]);
const TYPES = new Map([
  ...T('BCS1 BCS3', 'A220', 'Airbus A220'),
  ...T('A318', 'A318', 'Airbus A318', 'Airbus A320 family'),
  ...T('A319', 'A319', 'Airbus A319', 'Airbus A320 family'),
  ...T('A320', 'A320', 'Airbus A320', 'Airbus A320 family'),
  ...T('A321', 'A321', 'Airbus A321', 'Airbus A320 family'),
  ...T('A19N', 'A319neo', 'Airbus A319neo', 'Airbus A320 family'),
  ...T('A20N', 'A320neo', 'Airbus A320neo', 'Airbus A320 family'),
  ...T('A21N', 'A321neo', 'Airbus A321neo', 'Airbus A320 family'),
  ...T('A306 A30B', 'A300', 'Airbus A300'),
  ...T('A310', 'A310', 'Airbus A310'),
  ...T('A332 A333', 'A330', 'Airbus A330'),
  ...T('A338 A339', 'A330neo', 'Airbus A330neo', 'Airbus A330'),
  ...T('A342 A343 A345 A346', 'A340', 'Airbus A340'),
  ...T('A359 A35K', 'A350', 'Airbus A350'),
  ...T('A388', 'A380', 'Airbus A380'),
  ...T('A3ST A337', 'Beluga', 'Airbus Beluga'),
  ...T('A400', 'A400M', 'Airbus A400M'),
  ...T('B712', '717', 'Boeing 717'),
  ...T('B733 B734 B735 B736 B737 B738 B739', '737', 'Boeing 737'),
  ...T('B37M B38M B39M B3XM', '737 MAX', 'Boeing 737 MAX', 'Boeing 737'),
  ...T('B742 B744 B748', '747', 'Boeing 747'),
  ...T('B752 B753', '757', 'Boeing 757'),
  ...T('B762 B763 B764', '767', 'Boeing 767'),
  ...T('B772 B773 B77L B77W', '777', 'Boeing 777'),
  ...T('B778 B779', '777X', 'Boeing 777X', 'Boeing 777'),
  ...T('B788 B789 B78X', '787', 'Boeing 787'),
  ...T('MD11', 'MD-11', 'McDonnell Douglas MD-11'),
  ...T('E170 E75L E75S', 'E175', 'Embraer E175', 'Embraer E-Jet'),
  ...T('E190', 'E190', 'Embraer E190', 'Embraer E-Jet'),
  ...T('E195', 'E195', 'Embraer E195', 'Embraer E-Jet'),
  ...T('E290 E295', 'E2', 'Embraer E-Jet E2', 'Embraer E-Jet'),
  ...T('CRJ2 CRJ7 CRJ9 CRJX', 'CRJ', 'Bombardier CRJ'),
  ...T('DH8A DH8B DH8C DH8D', 'Dash 8', 'De Havilland Dash 8'),
  ...T('AT43 AT45 AT46', 'ATR 42', 'ATR 42', 'ATR 42 and 72'),
  ...T('AT72 AT75 AT76', 'ATR 72', 'ATR 72', 'ATR 42 and 72'),
  ...T('SF34', 'Saab 340', 'Saab 340'),
  ...T('F100', 'Fokker 100', 'Fokker 100'),
  ...T('RJ85 RJ1H', 'Avro RJ', 'Avro RJ'),
  ...T('A124', 'An-124', 'Antonov An-124'),
  ...T('IL76', 'Il-76', 'Ilyushin Il-76'),
  ...T('C130 C30J', 'Hercules', 'Lockheed Hercules'),
  ...T('C17', 'C-17', 'Boeing C-17'),
  ...T('K35R', 'KC-135', 'Boeing KC-135'),
  ...T('F18 F18S', 'F/A-18', 'Boeing F/A-18 Hornet'),
  ...T('F35', 'F-35', 'Lockheed F-35'),
  ...T('C152', 'Cessna 152', 'Cessna 152'),
  ...T('C172', 'Cessna 172', 'Cessna 172'),
  ...T('C182', 'Cessna 182', 'Cessna 182'),
  ...T('C208', 'Caravan', 'Cessna Caravan'),
  ...T('C25A C25B C25C C25M C510 C525 C550 C560 C56X C680 C68A C700 C750', 'Citation', 'Cessna Citation'),
  ...T('P28A P28B P28R', 'Cherokee', 'Piper Cherokee'),
  ...T('PA34', 'Seneca', 'Piper Seneca'),
  ...T('SR20 SR22', 'Cirrus', 'Cirrus SR22'),
  ...T('DA40', 'DA40', 'Diamond DA40', 'Diamond'),
  ...T('DA42 DA62', 'Diamond twin', 'Diamond twin', 'Diamond'),
  ...T('PC6T', 'Porter', 'Pilatus Porter'),
  ...T('PC7 PC9 PC21', 'Pilatus trainer', 'Pilatus trainer'),
  ...T('PC12', 'PC-12', 'Pilatus PC-12'),
  ...T('PC24', 'PC-24', 'Pilatus PC-24'),
  ...T('E50P', 'Phenom 100', 'Embraer Phenom', 'Embraer Phenom'),
  ...T('E55P', 'Phenom 300', 'Embraer Phenom', 'Embraer Phenom'),
  ...T('GLF4 GLF5 GLF6 GA5C GA6C GA7C', 'Gulfstream', 'Gulfstream'),
  ...T('GLEX GL5T GL7T', 'Global', 'Bombardier Global'),
  ...T('CL30 CL35 CL60', 'Challenger', 'Bombardier Challenger'),
  ...T('F2TH F900 FA7X FA8X', 'Falcon', 'Dassault Falcon'),
  ...T('LJ35 LJ45 LJ60 LJ75', 'Learjet', 'Learjet'),
  ...T('EC30 AS50', 'H125', 'Airbus H125 helicopter', 'Airbus light helicopters'),
  ...T('EC35', 'H135', 'Airbus H135 helicopter', 'Airbus light helicopters'),
  ...T('EC45 H145', 'H145', 'Airbus H145 helicopter', 'Airbus light helicopters'),
  ...T('A109 A119', 'AW109', 'Leonardo AW109 helicopter', 'Leonardo helicopters'),
  ...T('A139 A169', 'AW139', 'Leonardo AW139 helicopter', 'Leonardo helicopters'),
  ...T('R22 R44 R66', 'Robinson', 'Robinson helicopter'),
  ...T('B06 B407', 'Bell', 'Bell helicopter'),
]);

// Airlines by the ICAO prefix of the callsign (SWR123 -> Swiss): shorter and steadier than
// the names in route data, which spell out "International Air Lines" and the like.
const AIRLINES = Object.fromEntries(`SWR Swiss|EDW Edelweiss|OAW Helvetic|DLH Lufthansa|CLH Lufthansa|GEC Lufthansa Cargo|EWG Eurowings
|AUA Austrian|BEL Brussels Airlines|EZY easyJet|EJU easyJet|EZS easyJet|RYR Ryanair|RUK Ryanair|WZZ Wizz Air|WMT Wizz Air|VLG Vueling
|IBE Iberia|IBS Iberia Express|AEA Air Europa|VOE Volotea|TAP TAP|AFR Air France|HOP Air France|KLM KLM|TRA Transavia|TVF Transavia
|BAW British Airways|SHT British Airways|VIR Virgin Atlantic|UAE Emirates|QTR Qatar Airways|ETD Etihad|THY Turkish Airlines
|PGT Pegasus|SXS SunExpress|SAS SAS|FIN Finnair|NAX Norwegian|NOZ Norwegian|NSZ Norwegian|ICE Icelandair|LOT LOT|CSA Czech Airlines
|AEE Aegean|ITY ITA Airways|CTN Croatia Airlines|BTI airBaltic|LGL Luxair|AMC Air Malta|TOM TUI|TFL TUI|JAF TUI|CFG Condor|CAI Corendon
|DAL Delta|UAL United|AAL American|ACA Air Canada|SIA Singapore Airlines|CPA Cathay Pacific|CCA Air China|CES China Eastern
|CSN China Southern|KAL Korean Air|JAL Japan Airlines|ANA ANA|QFA Qantas|AIC Air India|ELY El Al|SVA Saudia|OMA Oman Air|GFA Gulf Air
|RJA Royal Jordanian|MEA Middle East Airlines|MSR EgyptAir|RAM Royal Air Maroc|ETH Ethiopian|TAR Tunisair|DAH Air Algerie|AFL Aeroflot
|FDX FedEx|UPS UPS|DHK DHL|BCS DHL|CLX Cargolux|SAZ Rega|SUI Swiss Air Force|GAF German Air Force|RCH US Air Force`
  .split('|').map((s) => s.trim()).map((s) => [s.slice(0, 3), s.slice(4)]));

const title = (s) => s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

// { short, full, family } for an ICAO type, or worked out from the model name ("Airbus A220-300",
// from the server's lookup) or the feed's description ("AIRBUS A-220-300"); null when nothing is known.
export function typeNames(type, model, desc) {
  const known = type && TYPES.get(type.toUpperCase());
  if (known) return { short: known[0], full: known[1], family: known[2] };
  const name = model || (desc && title(desc));
  if (!name) return type ? { short: type, full: type, family: type } : null;
  const words = name.trim().split(/\s+/);
  const short = words.length > 1 ? words.slice(1).join(' ') : name;
  return { short, full: name, family: name };
}

// Airline name for a callsign, from its ICAO prefix, else from the route data with the usual
// suffixes taken off. null for callsigns that are registrations (private flights).
export function airlineName(callsign, airline) {
  const prefix = /^([A-Z]{3})\d/.exec(callsign?.trim() ?? '')?.[1];
  if (prefix && AIRLINES[prefix]) return AIRLINES[prefix];
  if (!airline) return null;
  return airline.replace(/\s+(International\s+)?(Air\s?Lines?|Airlines|Airline|Aviation|Ltd\.?|Limited|AG|S\.?A\.?|GmbH)$/i, '').trim() || airline;
}

// The airport part of a name: "Zurich Airport" -> "Zurich".
export const placeName = (name) => name?.replace(/\s*\(.*\)$/, '')
  .replace(/^(Aéroport|Aeroporto|Aeropuerto|Flughafen)(\s+(de|di|del|d'))?\s+/i, '')
  .replace(/\s+((International|Intl\.?|Regional)\s+)?(Airport|Air Base|Aerodrome|Airfield)$/i, '')
  .trim() || name;
