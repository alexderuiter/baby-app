// Weight-for-age references of the Dutch growth charts used by the consultatiebureau
// (TNO "Groeidiagram 0-15 maanden NL 2010", from the Fifth Dutch Growth Study, 2009).
// LMS parameters per age, copied from github.com/growthcharts/nlreferences
// (data-raw/data/nl2009/nl_2009_wgt_{male,female}_nl.txt): Schönbeck Y, Talma H, van Dommelen P,
// et al. (2011) PLoS ONE 6(11): e27608. Age converted from years to days (x 365.25), kept up to 2 years.
// Each row: [age in days, L, M (median, kg), S].

export const SOURCE = 'TNO groeidiagram NL 2010 (Vijfde Landelijke Groeistudie)';

const REF = {
  girl: [
    [7.0,1.1962,3.6628,0.1154], [14.0,1.1741,3.8342,0.1154], [21.0,1.1519,4.0065,0.1154],
    [28.0,1.1297,4.1789,0.1153], [35.0,1.1076,4.3503,0.1153], [42.0,1.0854,4.5224,0.1153],
    [49.0,1.0632,4.6936,0.1155], [56.0,1.0412,4.8625,0.1152], [63.0,1.0191,5.0303,0.1152],
    [70.0,0.9972,5.1949,0.1153], [84.0,0.9535,5.5179,0.1153], [98.0,0.9104,5.8277,0.1154],
    [112.0,0.8679,6.1234,0.1151], [126.0,0.826,6.404,0.1153], [140.0,0.7851,6.6676,0.1153],
    [154.0,0.7452,6.9162,0.1155], [168.0,0.7062,7.1525,0.1152], [182.0,0.6684,7.376,0.1151],
    [196.0,0.6317,7.5878,0.1153], [224.0,0.5617,7.9784,0.1157], [252.0,0.4965,8.3264,0.1157],
    [280.0,0.4358,8.6387,0.1158], [308.0,0.3795,8.9207,0.116], [336.0,0.3274,9.1799,0.1157],
    [364.0,0.2789,9.4245,0.1159], [392.0,0.2338,9.6592,0.1159], [420.0,0.1917,9.8866,0.1167],
    [448.0,0.1522,10.1078,0.1162], [547.9,0.0286,10.8514,0.1172], [730.5,-0.1547,12.1634,0.118]
  ],
  boy: [
    [14.0,1.4638,3.9543,0.119], [21.0,1.443,4.1581,0.1189], [28.0,1.4221,4.3617,0.1186],
    [35.0,1.4013,4.5639,0.1182], [42.0,1.3805,4.766,0.1177], [49.0,1.3596,4.9664,0.1177],
    [56.0,1.339,5.163,0.1172], [63.0,1.3182,5.3572,0.1168], [70.0,1.2976,5.5461,0.1165],
    [84.0,1.2566,5.9123,0.1159], [98.0,1.2161,6.2584,0.1152], [112.0,1.1762,6.5844,0.1146],
    [126.0,1.1369,6.8907,0.1144], [140.0,1.0985,7.1755,0.1141], [154.0,1.061,7.4405,0.1131],
    [168.0,1.0243,7.6879,0.113], [182.0,0.9886,7.9179,0.1124], [196.0,0.954,8.1323,0.1122],
    [224.0,0.8877,8.5236,0.1108], [252.0,0.8255,8.876,0.1101], [280.0,0.7673,9.2014,0.1095],
    [308.0,0.7129,9.5065,0.1093], [336.0,0.6623,9.7936,0.1087], [364.0,0.615,10.0659,0.1087],
    [392.0,0.5709,10.3252,0.1084], [420.0,0.5295,10.5737,0.1079], [448.0,0.4908,10.8122,0.1081],
    [547.9,0.3698,11.6017,0.1079], [730.5,0.1936,12.9084,0.1084]
  ],
};

// LMS at an age in days (linear interpolation), or null outside the table.
export function lmsAt(sex, days) {
  const t = REF[sex];
  if (!t || days < t[0][0] || days > t.at(-1)[0]) return null;
  let i = 1;
  while (t[i][0] < days) i++;
  const [a, b] = [t[i - 1], t[i]];
  const f = (days - a[0]) / (b[0] - a[0] || 1);
  return { L: a[1] + f * (b[1] - a[1]), M: a[2] + f * (b[2] - a[2]), S: a[3] + f * (b[3] - a[3]) };
}

export const firstDay = sex => REF[sex]?.[0][0] ?? null;
export const lastDay = sex => REF[sex]?.at(-1)[0] ?? null;

// SD score (z) of a weight in kg; weight in kg at an SD score.
export function zOf(lms, kg) {
  const { L, M, S } = lms;
  return Math.abs(L) < 1e-6 ? Math.log(kg / M) / S : ((kg / M) ** L - 1) / (L * S);
}
export function kgAt(lms, z) {
  const { L, M, S } = lms;
  return Math.abs(L) < 1e-6 ? M * Math.exp(S * z) : M * (1 + L * S * z) ** (1 / L);
}

// Percentile (0-100) of an SD score, via the normal distribution.
export function percentile(z) {
  // Abramowitz-Stegun 7.1.26 approximation of erf, accurate to ~1e-7.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 50 * (1 + Math.sign(z) * erf);
}
