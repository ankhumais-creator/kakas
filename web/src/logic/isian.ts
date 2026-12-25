/** `<paket>`, `<IZIN>`: kata huruf dipisah spasi tunggal. Pengalihan `cat <a >b` bukan isian. */
export const POLA_ISIAN = /<\p{L}+(?: \p{L}+)*>/u;
