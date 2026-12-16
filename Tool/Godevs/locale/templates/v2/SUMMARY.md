# Locale import v2 — A–Z batches

Generated: 2026-12-15 by `backend/scripts/locale-import/build-locale-batches.js`

**Total rows: 30540** (existing curated: 3643 · new from Wikidata/Wikipedia: 26897)

Excluded placeholder batches: `locale-import-batch-fr.csv`, `locale-import-batch-us.csv` (replaced by real places).

| Letter | Rows | Countries (existing + new) |
| --- | ---: | --- |
| A | 1353 | Afghanistan 10+19 · Albania 16+44 · Algeria 18+62 · Andorra 13+12 · Angola 16+8 · Antigua and Barbuda 14+1 · Argentina 22+278 · Armenia 21+39 · Australia 25+425 · Austria 17+233 · Azerbaijan 23+37 |
| B | 1336 | Bahamas 30 · Bahrain 30 · Bangladesh 80 · Barbados 25 · Belarus 70 · Belgium 200 · Belize 30 · Benin 20 · Bhutan 30 · Bolivia 80 · Bosnia and Herzegovina 60 · Botswana 32 · Brazil 450 · Brunei 20 · Bulgaria 150 · Burkina Faso 20 · Burundi 9 |
| C | 2833 | Cambodia 48+50 · Cameroon 52+3 · Canada 57+393 · Cape Verde 25 · Central African Republic 10 · Chad 15 · Chile 200 · China 1000 · Colombia 200 · Comoros 6 · Costa Rica 100 · Côte d'Ivoire 29 · Croatia 200 · Cuba 115 · Cyprus 80 · Czech Republic 250 |
| D | 264 | Denmark 150 · Djibouti 15 · Dominica 13 · Dominican Republic 46 · DR Congo 40 |
| E | 527 | Ecuador 10+90 · Egypt 12+238 · El Salvador 7+8 · Equatorial Guinea 3+2 · Eritrea 4+5 · Estonia 6+54 · Eswatini 4+4 · Ethiopia 8+72 |
| F | 1350 | Fiji 7+23 · Finland 9+111 · France 12+1188 |
| G | 1509 | Gabon 24 · Gambia 10 · Georgia 120 · Germany 700 · Ghana 60 · Greece 450 · Grenada 15 · Guatemala 80 · Guinea 15 · Guinea-Bissau 10 · Guyana 25 |
| H | 248 | Haiti 16+3 · Honduras 24+5 · Hungary 36+164 |
| I | 3080 | Iceland 15+85 · India 30+770 · Indonesia 18+332 · Iran 17+233 · Iraq 80 · Ireland 17+133 · Israel 15+135 · Italy 20+1180 |
| J | 3945 | Jamaica 45 · Japan 3000+800 · Jordan 100 |
| K | 294 | Kazakhstan 80 · Kenya 120 · Kiribati 8 · Kosovo 21 · Kuwait 25 · Kyrgyzstan 40 |
| L | 352 | Laos 38 · Latvia 60 · Lebanon 60 · Lesotho 16 · Liberia 13 · Libya 40 · Liechtenstein 15 · Lithuania 70 · Luxembourg 40 |
| M | 1647 | Madagascar 60 · Malawi 30 · Malaysia 200 · Maldives 30 · Mali 30 · Malta 60 · Marshall Islands 8 · Mauritania 20 · Mauritius 40 · Mexico 600 · Micronesia (FSM) 1+9 · Moldova 40 · Monaco 19 · Mongolia 60 · Montenegro 50 · Morocco 250 · Mozambique 40 · Myanmar 100 |
| N | 1054 | Namibia 60 · Nauru 5 · Nepal 120 · Netherlands 250 · New Zealand 200 · Nicaragua 39 · Niger 20 · Nigeria 80 · North Korea 30 · North Macedonia 50 · Norway 200 |
| O | 60 | Oman 60 |
| P | 1379 | Pakistan 150 · Palau 10 · Panama 60 · Papua New Guinea 30 · Paraguay 29 · Peru 250 · Philippines 200 · Poland 300 · Portugal 350 |
| Q | 40 | Qatar 40 |
| R | 760 | Republic of the Congo 20 · Romania 200 · Russia 500 · Rwanda 40 |
| S | 3079 | Saint Kitts and Nevis 15 · Saint Lucia 18 · Saint Vincent and the Grenadines 15 · Samoa 15 · San Marino 15 · São Tomé and Príncipe 10 · Saudi Arabia 120 · Senegal 41 · Serbia 120 · Seychelles 30 · Sierra Leone 15 · Singapore 80 · Slovakia 100 · Slovenia 80 · Solomon Islands 15 · Somalia 15 · South Africa 300 · South Korea 300 · South Sudan 10 · Spain 1000 · Sri Lanka 120 · Sudan 40 · Suriname 25 · Sweden 200 · Switzerland 300 · Syria 80 |
| T | 1427 | Taiwan 200 · Tajikistan 30 · Tanzania 120 · Thailand 372 · Timor-Leste 15 · Togo 15 · Tonga 15 · Trinidad and Tobago 30 · Tunisia 100 · Turkey 500 · Turkmenistan 25 · Tuvalu 5 |
| U | 3440 | Uganda 60 · Ukraine 200 · United Arab Emirates 120 · United Kingdom 900 · United States 2000 · Uruguay 60 · Uzbekistan 100 |
| V | 426 | Vanuatu 15 · Vatican City 15 · Venezuela 100 · Vietnam 296 |
| Y | 40 | Yemen 40 |
| Z | 97 | Zambia 50 · Zimbabwe 47 |

## Rejected candidates

- no English label: 40
- admin region belongs to another country: 314
- duplicate name: 285
- duplicate of existing (near + similar name): 56
- multi-country item without confirming admin region: 257
- submerged feature: 9
- name too long: 1
- same as country: 8

Flags: any answer can be passed up front (--letters, --env, --action, --images, --limit, --created-by, --yes), for example:


bash backend/scripts/locale-import/locale-push.sh --letters A-D --env prod --action draft --images with

Files

locale-push.sh: the menu itself.
push-helper.js (new): builds the letter table and the summaries.
import-locales.js: the prod-env fix, plus two new options. One skips places already in the database; the other skips places that have no photos.
For a first real push, I'd do one small letter (for example Q, 40 places) to Production as a draft and check it in the admin panel before doing the rest.