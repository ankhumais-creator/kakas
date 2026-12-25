import { describe, expect, it } from 'vitest';
import { POLA_ISIAN } from '../isian';
import {
  PenguraiTerminal,
  awalanBersama,
  bacaBagikan,
  isiCalon,
  kataDiKursor,
  rapikanPerintah,
  tambahKeluaran,
  teksBagikan,
} from '../terminal';

const GEMA = "stty -echo cols 48; set +o emacs +o vi; PS1='@@KKS:$?:$PWD@@'; PS2=\r\n";

/** Alirkan potongan data, rangkum jadi isi layar + daftar penanda. */
function alirkan(potongan: string[], pengurai = new PenguraiTerminal()) {
  let layar = '';
  const penanda: [number, string][] = [];
  for (const data of potongan) {
    for (const p of pengurai.dorong(data)) {
      if (p.jenis === 'penanda') penanda.push([p.kode, p.cwd]);
      else layar = p.jenis === 'bersih' ? '' : tambahKeluaran(layar, p.teks);
    }
  }
  return { layar, penanda };
}

const siap = (...potongan: string[]) => alirkan(['@@KKS:0:/@@', ...potongan]);

describe('PenguraiTerminal', () => {
  it('membuang gema baris init sebelum penanda pertama', () => {
    expect(alirkan(['device:/ $ ' + GEMA, '@@KKS:0:/@@'])).toEqual({ layar: '', penanda: [[0, '/']] });
  });

  it('mengenali penanda yang terpotong di posisi mana pun dan menempel di output', () => {
    const aliran = GEMA + '@@KKS:0:/@@halo\r\n@@KKS:0:/sdcard@@tanpabaris@@KKS:1:/sdcard@@';
    const benar = { layar: 'halo\ntanpabaris', penanda: [[0, '/'], [0, '/sdcard'], [1, '/sdcard']] };
    for (let i = 0; i <= aliran.length; i++) {
      expect(alirkan([aliran.slice(0, i), aliran.slice(i)])).toEqual(benar);
    }
    expect(alirkan(aliran.split(''))).toEqual(benar);
  });

  it('kode 130 sesudah Ctrl+C', () => {
    expect(siap('\r\n@@KKS:130:/sdcard@@').penanda[1]).toEqual([130, '/sdcard']);
  });

  it('membuang ANSI walau terpotong', () => {
    const aliran = '\x1b[1;31mmerah\x1b[0m \x1b]0;judul\x07biasa\x1b(B\r\n';
    for (let i = 0; i <= aliran.length; i++) {
      expect(siap(aliran.slice(0, i), aliran.slice(i)).layar).toBe('merah biasa\n');
    }
  });

  it('\\r sendirian menimpa baris, \\r\\n tetap baris baru', () => {
    expect(siap('a\r\nunduh 10%', '\runduh 90%', '\r', '\nselesai\r\r\n').layar).toBe('a\nunduh 90%\nselesai\n');
    expect(siap('1%\r\x1b[K', '2%').layar).toBe('2%');
  });

  it('\\x1b[H dan \\x1b[2J mengosongkan layar', () => {
    expect(siap('lama\r\n\x1b[', 'Hbaru').layar).toBe('baru');
    expect(siap('lama\x1b[2Jbaru').layar).toBe('baru');
  });

  it('teks berisi @ tetap keluar', () => {
    expect(siap('andi@', 'hp\r\n', 'a@@b\r\n').layar).toBe('andi@hp\na@@b\n');
  });
});

describe('rapikanPerintah', () => {
  it('membuang awalan $ dan adb shell, termasuk -s', () => {
    expect(rapikanPerintah('$ pm list packages')).toBe('pm list packages');
    expect(rapikanPerintah('adb shell settings get system font_scale')).toBe('settings get system font_scale');
    expect(rapikanPerintah('$ adb -s 1234abcd shell wm size')).toBe('wm size');
  });

  it('mengupas kutip yang membungkus seluruh perintah saja', () => {
    expect(rapikanPerintah('adb shell "wm density 420"')).toBe('wm density 420');
    expect(rapikanPerintah("adb shell 'echo \"a b\"'")).toBe('echo "a b"');
    expect(rapikanPerintah('adb shell "echo \\"a\\""')).toBe('echo "a"');
    expect(rapikanPerintah('adb shell "a" && "b"')).toBe('"a" && "b"');
    expect(rapikanPerintah("echo 'x'")).toBe("echo 'x'");
  });

  it('adb logcat / reboot, banyak baris, adb shell kosong dibuang', () => {
    expect(rapikanPerintah('adb logcat -d -t 100')).toBe('logcat -d -t 100');
    expect(rapikanPerintah('adb reboot bootloader')).toBe('reboot bootloader');
    expect(rapikanPerintah('adb shell\r\n$ id\r\nadb shell ls /sdcard\r\n')).toBe('id\nls /sdcard');
    expect(rapikanPerintah('adb shell')).toBe('');
    expect(rapikanPerintah('adb devices')).toBe('adb devices');
  });
});

describe('kataDiKursor', () => {
  const di = (teks: string, kursor = teks.length) => kataDiKursor(teks, kursor);

  it('tahu kata perintah dan argumen', () => {
    expect(di('ge')).toEqual({ awal: 0, kata: 'ge', perintah: true });
    expect(di('ls /sd')).toEqual({ awal: 3, kata: '/sd', perintah: false });
    expect(di('ls /sd', 1)).toEqual({ awal: 0, kata: 'l', perintah: true });
    expect(di('pm list ')).toEqual({ awal: 8, kata: '', perintah: false });
    for (const sebelum of ['a | ', 'a; ', 'a && ', 'a || ', '(', 'a &', 'a\n']) {
      expect(di(`${sebelum}gr`)).toEqual({ awal: sebelum.length, kata: 'gr', perintah: true });
    }
    for (const sebelum of ['a > ', 'a <', 'a 2>&']) expect(di(`${sebelum}gr`).perintah).toBe(false);
  });

  it('mengupas kutip dan backslash', () => {
    expect(di('cat My\\ Fol')).toEqual({ awal: 4, kata: 'My Fol', perintah: false });
    expect(di('cat "/sdcard/a b/c')).toEqual({ awal: 4, kata: '/sdcard/a b/c', perintah: false });
    expect(di("cat 'x|y")).toEqual({ awal: 4, kata: 'x|y', perintah: false });
  });
});

describe('lengkapan', () => {
  it('mengisi calon, meng-escape karakter khusus, spasi cuma buat bukan folder', () => {
    expect(isiCalon('cat My', 4, 6, "My File ($1) 'a'.txt", true).teks).toBe("cat My\\ File\\ \\(\\$1\\)\\ \\'a\\'.txt ");
    expect(isiCalon('ls Down -l', 3, 7, 'Download/', true)).toEqual({ teks: 'ls Download/ -l', kursor: 12 });
    expect(isiCalon('pm clear com.wh', 9, 15, 'com.whatsapp', false).teks).toBe('pm clear com.whatsapp');
  });

  it('awalan bersama', () => {
    expect(awalanBersama(['settings', 'setprop', 'set'])).toBe('set');
    expect(awalanBersama(['a', 'b'])).toBe('');
    expect(awalanBersama([])).toBe('');
  });
});

describe('isian dan bagikan', () => {
  it('isian <...> tidak salah tangkap pengalihan', () => {
    for (const ada of ['pm clear <paket>', 'android.permission.<IZIN>', 'echo <nama paket>']) {
      expect(POLA_ISIAN.test(ada)).toBe(true);
    }
    for (const bukan of ['cat <a >b', 'cat < a > b', 'sort <in.txt >out', 'echo a<<EOF', '<>']) {
      expect(POLA_ISIAN.test(bukan)).toBe(false);
    }
  });

  it('tempelan hasil Bagikan dipisah jadi nama dan isi', () => {
    expect(bacaBagikan(teksBagikan('Bersih', 'echo a\necho b'))).toEqual({ nama: 'Bersih', isi: 'echo a\necho b' });
    expect(bacaBagikan(`# kakas-skrip: ${'n'.repeat(50)}\r\nls`)).toEqual({ nama: 'n'.repeat(40), isi: 'ls' });
    expect(bacaBagikan('# kakas-skrip: baru diketik')).toBeNull();
    expect(bacaBagikan('ls\n# kakas-skrip: x\n')).toBeNull();
  });
});
