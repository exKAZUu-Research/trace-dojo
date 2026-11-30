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
    public virtual TextInfo TextInfo { get; }
    public override bool Equals(object? value);
    public override int GetHashCode();
    public override string ToString();
  }
  public class TextInfo {
    public string CultureName { get; }
    public bool IsReadOnly { get; }
    public bool IsRightToLeft { get; }
    public virtual string ListSeparator { get; set; }
    public string ToTitleCase(string str);
    public virtual char ToLower(char c);
    public virtual string ToLower(string str);
    public virtual char ToUpper(char c);
    public virtual string ToUpper(string str);
    public override bool Equals(object? obj);
    public override int GetHashCode();
    public override string ToString();
  }
  public enum UnicodeCategory {
    UppercaseLetter = 0, LowercaseLetter = 1, TitlecaseLetter = 2, ModifierLetter = 3, OtherLetter = 4,
    NonSpacingMark = 5, SpacingCombiningMark = 6, EnclosingMark = 7, DecimalDigitNumber = 8, LetterNumber = 9,
    OtherNumber = 10, SpaceSeparator = 11, LineSeparator = 12, ParagraphSeparator = 13, Control = 14, Format = 15,
    Surrogate = 16, PrivateUse = 17, ConnectorPunctuation = 18, DashPunctuation = 19, OpenPunctuation = 20,
    ClosePunctuation = 21, InitialQuotePunctuation = 22, FinalQuotePunctuation = 23, OtherPunctuation = 24,
    MathSymbol = 25, CurrencySymbol = 26, ModifierSymbol = 27, OtherSymbol = 28, OtherNotAssigned = 29
  }
  public static class CharUnicodeInfo {
    public static UnicodeCategory GetUnicodeCategory(char ch);
    public static UnicodeCategory GetUnicodeCategory(int codePoint);
    public static UnicodeCategory GetUnicodeCategory(string s, int index);
    public static double GetNumericValue(char ch);
    public static double GetNumericValue(string s, int index);
    public static int GetDecimalDigitValue(char ch);
    public static int GetDecimalDigitValue(string s, int index);
  }
  public sealed class NumberFormatInfo : IFormatProvider {
    public NumberFormatInfo();
    public static NumberFormatInfo CurrentInfo { get; }
    public static NumberFormatInfo InvariantInfo { get; }
    public static NumberFormatInfo GetInstance(IFormatProvider? formatProvider);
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
    public static DateTimeFormatInfo GetInstance(IFormatProvider? provider);
    public bool IsReadOnly { get; }
    public string RFC1123Pattern { get; }
    public string SortableDateTimePattern { get; }
    public string UniversalSortableDateTimePattern { get; }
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
  public enum TimeSpanStyles { None = 0, AssumeNegative = 1 }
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
