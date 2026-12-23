using System.Security.Cryptography;
using System.Text;

namespace OnlineBalancers.Providers;

internal static class AladinBorth
{
    private static readonly string FingerprintHash = ComputeSha256Hex("fingerprint-alloha");

    public static string Compute(string viewporti)
    {
        if (string.IsNullOrEmpty(viewporti))
            return string.Empty;

        var transformed = Z9(Zz(Zy(viewporti, false), false), false);
        return $"{FingerprintHash}|{transformed}";
    }

    private static string Zy(string zj, bool zr = false)
    {
        var zs = zj.Length;
        if (zs <= 0)
            return zj;

        var zb = 0;
        while ((1 << zb) < zs)
            zb++;

        static int Zk(int q1)
        {
            if (q1 == 0)
                return 0;
            var q2 = 1;
            while (q1 > 1)
            {
                q2++;
                q1 >>= 1;
            }
            return q2;
        }

        var zpCounts = new int[zb + 1];
        for (var zl = 0; zl < zs; zl++)
            zpCounts[Zk(zl)]++;

        var zp = new string[zb + 1];
        var zf = 0;
        for (var zh = zb; zh >= 0; zh--)
        {
            var zx = zpCounts[zh];
            zp[zh] = zj.Substring(zf, zx);
            zf += zx;
        }

        var zyIdx = new int[zb + 1];
        var zw = new char[zs];
        for (var zv = 0; zv < zs; zv++)
        {
            var zk = Zk(zv);
            zw[zv] = zp[zk][zyIdx[zk]++];
        }

        var q0 = new string(zw);
        if (zr && q0.Length > 1)
            q0 = q0[1..] + q0[0];
        return q0;
    }

    private static string Zz(string zj, bool zr = false)
    {
        var zs = zj.Length;
        if (zs <= 0)
            return zj;

        var zb = 0;
        while ((1 << zb) < zs)
            zb++;

        int Zk(int q0)
        {
            if (q0 == 0)
                return zb;
            var q1 = 0;
            while ((1 & q0) == 0)
            {
                q1++;
                q0 >>= 1;
            }
            return q1;
        }

        var zpCounts = new int[zb + 1];
        for (var zl = 0; zl < zs; zl++)
            zpCounts[Zk(zl)]++;

        var zp = new string[zb + 1];
        var zf = 0;
        for (var zh = 0; zh <= zb; zh++)
        {
            zp[zh] = zj.Substring(zf, zpCounts[zh]);
            zf += zpCounts[zh];
        }

        var zx = new int[zb + 1];
        var zyChars = new char[zs];
        for (var zw = 0; zw < zs; zw++)
        {
            var zv = Zk(zw);
            zyChars[zw] = zp[zv][zx[zv]++];
        }

        var zkRes = new string(zyChars);
        if (zr && zkRes.Length > 2)
            zkRes = zkRes[^2..] + zkRes[..^2];
        return zkRes;
    }

    private static bool IsPrime(int n)
    {
        if (n < 2)
            return false;
        if (n % 2 == 0)
            return n == 2;
        for (var w = 3; w * w <= n; w += 2)
        {
            if (n % w == 0)
                return false;
        }
        return true;
    }

    private static string Z9(string zj, bool zr = false)
    {
        var zs = zj.Length;
        if (zs <= 1)
            return zj;

        var w = Math.Max(2, zs + 1);
        while (!IsPrime(w))
            w++;
        var zk = w;

        var zpVisited = new bool[zs];
        var zl = new List<int>(zs);
        var zp = 0;
        while (zl.Count < zs)
        {
            zp = (zp + 2) % zk;
            if (zp < zs && !zpVisited[zp])
            {
                zl.Add(zp);
                zpVisited[zp] = true;
            }
        }

        var zf = new char[zs];
        for (var zh = 0; zh < zs; zh++)
            zf[zl[zh]] = zj[zh];

        var zx = new string(zf);
        if (zr && zx.Length > 1)
            zx = zx[1..] + zx[0];
        return zx;
    }

    internal static string ComputeSha256Hex(string input)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }
}
