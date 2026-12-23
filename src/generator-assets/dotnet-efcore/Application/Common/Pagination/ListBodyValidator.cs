using FluentValidation;
using __App__.Application.Common.Errors;

namespace __App__.Application.Common.Pagination;

public abstract class ListBodyValidator<TFilters> : AbstractValidator<ListBody<TFilters>> where TFilters : class
{
    protected ListBodyValidator(IReadOnlyCollection<string> sortKeys)
    {
        RuleFor(x => x.Page).GreaterThanOrEqualTo(1).When(x => x.Page is not null);
        // `limit` is not validated: ToPaginatedListAsync clamps it (ListDefaults.ClampLimit, api-contract §3).
        RuleFor(x => x.SortBy)
            .Must(s => s is null || sortKeys.Contains(s))
            .WithMessage(x => string.Format(Messages.InvalidSort, x.SortBy));
    }
}
