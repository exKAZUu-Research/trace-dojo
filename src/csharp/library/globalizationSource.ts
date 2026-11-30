/**
 * The declarations of `System.Globalization`, in C#: the two cultures this grader has (see `cultures.ts`) and the
 * styles that parsing takes. Members without bodies are implemented natively (see `nativesGlobalization.ts`).
 */
export const GLOBALIZATION_SOURCE = String.raw`
namespace System.Globalization {
  public class CultureInfo : IFormatProvider {
    public CultureInfo(string name);
    public static CultureInfo CurrentCulture { get; set; }
    public static CultureInfo CurrentUICulture { get; set; }
    public static CultureInfo InvariantCulture { get; }
    public static CultureInfo GetCultureInfo(string name);
    public virtual string Name { get; }
    public virtual string DisplayName { get; }
    public virtual string EnglishName { get; }
    public virtual string NativeName { get; }
    public virtual string TwoLetterISOLanguageName { get; }
    public bool IsReadOnly { get; }
    public virtual object? GetFormat(Type? formatType);
    public virtual NumberFormatInfo NumberFormat { get; }
    public virtual DateTimeFormatInfo DateTimeFormat { get; }
    public override bool Equals(object? value);
    public override int GetHashCode();
    public override string ToString();
  }
  public sealed class NumberFormatInfo : IFormatProvider {
    public NumberFormatInfo();
    public static NumberFormatInfo CurrentInfo { get; }
    public static NumberFormatInfo InvariantInfo { get; }
    public bool IsReadOnly { get; }
    public string NumberDecimalSeparator { get; set; }
    public string NumberGroupSeparator { get; set; }
    public string NegativeSign { get; set; }
    public string PositiveSign { get; set; }
    public string NaNSymbol { get; set; }
    public string PositiveInfinitySymbol { get; set; }
    public string NegativeInfinitySymbol { get; set; }
    public string PercentSymbol { get; set; }
    public string PerMilleSymbol { get; set; }
    public string PercentDecimalSeparator { get; set; }
    public string PercentGroupSeparator { get; set; }
    public string CurrencySymbol { get; set; }
    public string CurrencyDecimalSeparator { get; set; }
    public string CurrencyGroupSeparator { get; set; }
    public int NumberDecimalDigits { get; set; }
    public int PercentDecimalDigits { get; set; }
    public int CurrencyDecimalDigits { get; set; }
    public int NumberNegativePattern { get; set; }
    public int PercentPositivePattern { get; set; }
    public int PercentNegativePattern { get; set; }
    public int CurrencyPositivePattern { get; set; }
    public int CurrencyNegativePattern { get; set; }
    public int[] NumberGroupSizes { get; set; }
    public int[] PercentGroupSizes { get; set; }
    public int[] CurrencyGroupSizes { get; set; }
    public object? GetFormat(Type? formatType);
  }
  public sealed class DateTimeFormatInfo : IFormatProvider {
    public DateTimeFormatInfo();
    public static DateTimeFormatInfo CurrentInfo { get; }
    public static DateTimeFormatInfo InvariantInfo { get; }
    public bool IsReadOnly { get; }
    public string ShortDatePattern { get; set; }
    public string LongDatePattern { get; set; }
    public string ShortTimePattern { get; set; }
    public string LongTimePattern { get; set; }
    public string FullDateTimePattern { get; set; }
    public string MonthDayPattern { get; set; }
    public string YearMonthPattern { get; set; }
    public string DateSeparator { get; set; }
    public string TimeSeparator { get; set; }
    public string AMDesignator { get; set; }
    public string PMDesignator { get; set; }
    public string[] MonthNames { get; set; }
    public string[] AbbreviatedMonthNames { get; set; }
    public string[] MonthGenitiveNames { get; set; }
    public string[] AbbreviatedMonthGenitiveNames { get; set; }
    public string[] DayNames { get; set; }
    public string[] AbbreviatedDayNames { get; set; }
    public string GetMonthName(int month);
    public string GetAbbreviatedMonthName(int month);
    public string GetDayName(DayOfWeek dayofweek);
    public string GetAbbreviatedDayName(DayOfWeek dayofweek);
    public object? GetFormat(Type? formatType);
  }
  public class CultureNotFoundException : ArgumentException {
    public CultureNotFoundException();
    public CultureNotFoundException(string? message);
    public CultureNotFoundException(string? paramName, string? message);
    public CultureNotFoundException(string? message, Exception? innerException);
  }
  [Flags]
  public enum NumberStyles {
    None = 0,
    AllowLeadingWhite = 1,
    AllowTrailingWhite = 2,
    AllowLeadingSign = 4,
    AllowTrailingSign = 8,
    AllowParentheses = 16,
    AllowDecimalPoint = 32,
    AllowThousands = 64,
    AllowExponent = 128,
    AllowCurrencySymbol = 256,
    AllowHexSpecifier = 512,
    AllowBinarySpecifier = 1024,
    Integer = 7,
    HexNumber = 515,
    BinaryNumber = 1027,
    Number = 111,
    Float = 167,
    Currency = 383,
    Any = 511,
  }
  [Flags]
  public enum DateTimeStyles {
    None = 0,
    AllowLeadingWhite = 1,
    AllowTrailingWhite = 2,
    AllowInnerWhite = 4,
    AllowWhiteSpaces = 7,
    NoCurrentDateDefault = 8,
    AdjustToUniversal = 16,
    AssumeLocal = 32,
    AssumeUniversal = 64,
    RoundtripKind = 128,
  }
}
`;
