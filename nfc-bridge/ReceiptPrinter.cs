using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

namespace FleetFlow.NfcBridge;

internal static class ReceiptPrinter
{
    private const int Width = 480;
    public const int MaxRows = 800;

    public static string[] ListQueues()
    {
        const uint localPrinters = 2;
        const uint printerInfoLevel = 2;
        const int insufficientBuffer = 122;
        if (EnumPrinters(localPrinters, null, printerInfoLevel, IntPtr.Zero, 0, out int size, out _))
            return [];
        int error = Marshal.GetLastWin32Error();
        if (error != insufficientBuffer || size <= 0) throw new Win32Exception(error);

        var buffer = Marshal.AllocHGlobal(size);
        try
        {
            if (!EnumPrinters(localPrinters, null, printerInfoLevel, buffer, size, out _, out int count))
                throw new Win32Exception();
            int stride = Marshal.SizeOf<PrinterInfo>();
            var queues = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
            for (int index = 0; index < count; index++)
            {
                var info = Marshal.PtrToStructure<PrinterInfo>(IntPtr.Add(buffer, index * stride));
                var driver = Marshal.PtrToStringUni(info.DriverName);
                var name = Marshal.PtrToStringUni(info.PrinterName);
                if (!string.IsNullOrWhiteSpace(name) && IsReceiptQueue(name, driver ?? ""))
                    queues.Add(name);
            }
            return [.. queues];
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }

    private static bool IsReceiptQueue(string name, string driver)
    {
        static string Normalize(string value) => value.Replace("-", "").Replace(" ", "").ToUpperInvariant();
        var model = Normalize(name);
        var driverModel = Normalize(driver);
        // Epson APD can use a shared receipt driver even for queues with a custom name.
        return model.Contains("TMT88VI", StringComparison.Ordinal) ||
               driverModel.Contains("TMT88VI", StringComparison.Ordinal) ||
               (driverModel.StartsWith("EPSONTMT", StringComparison.Ordinal) && driverModel.Contains("RECEIPT", StringComparison.Ordinal));
    }

    public static uint Print(string printer, Guid receiptId, byte[] bitmap)
    {
        const int bytesPerRow = Width / 8;
        if (bitmap.Length == 0 || bitmap.Length % bytesPerRow != 0 || bitmap.Length / bytesPerRow > MaxRows)
            throw new ArgumentException("印刷画像の寸法が正しくありません。");

        int rows = bitmap.Length / bytesPerRow;
        byte[] header = { 0x1b, 0x40, 0x1b, 0x61, 1, 0x1d, 0x76, 0x30, 0, bytesPerRow, 0, (byte)rows, (byte)(rows >> 8) };
        byte[] cut = { 0x1d, 0x56, 66, 8 };
        byte[] document = new byte[header.Length + bitmap.Length + cut.Length];
        header.CopyTo(document, 0);
        bitmap.CopyTo(document, header.Length);
        cut.CopyTo(document, header.Length + bitmap.Length);
        return Submit(printer, $"FleetFlow receipt {receiptId:N}", document);
    }

    public static uint Submit(string printer, string title, byte[] document)
    {
        if (!OpenPrinter(printer, out var handle, IntPtr.Zero)) throw new Win32Exception();
        try
        {
            var job = StartDocPrinter(handle, 1, new DocInfo { Name = title, DataType = "RAW" });
            if (job == 0) throw new Win32Exception();
            try
            {
                if (!StartPagePrinter(handle)) throw new Win32Exception();
                if (!WritePrinter(handle, document, document.Length, out int written) || written != document.Length)
                    throw new Win32Exception();
                if (!EndPagePrinter(handle) || !EndDocPrinter(handle)) throw new Win32Exception();
                return job;
            }
            catch
            {
                AbortPrinter(handle);
                throw;
            }
        }
        finally { ClosePrinter(handle); }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private sealed class DocInfo
    {
        public string Name = "";
        public string? OutputFile;
        public string DataType = "";
    }

    // Windows PRINTER_INFO_2W. Keep every member to preserve the native array stride.
    [StructLayout(LayoutKind.Sequential)]
    private struct PrinterInfo
    {
        public IntPtr ServerName, PrinterName, ShareName, PortName, DriverName, Comment, Location, DevMode;
        public IntPtr SepFile, PrintProcessor, Datatype, Parameters, SecurityDescriptor;
        public uint Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status, Jobs, AveragePpm;
    }

    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool EnumPrinters(uint flags, string? name, uint level, IntPtr buffer, int size, out int needed, out int count);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);
    [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint StartDocPrinter(IntPtr printer, int level, [In] DocInfo info);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool StartPagePrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool WritePrinter(IntPtr printer, byte[] bytes, int count, out int written);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndPagePrinter(IntPtr printer);
    [DllImport("winspool.drv", SetLastError = true)]
    private static extern bool EndDocPrinter(IntPtr printer);
    [DllImport("winspool.drv")]
    private static extern bool AbortPrinter(IntPtr printer);
    [DllImport("winspool.drv")]
    private static extern bool ClosePrinter(IntPtr printer);
}
