package claude

import (
	"context"
	"encoding/json"
	"fmt"
	"math"

	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/convmeta"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/internal/convdiag"
	kitutil "github.com/QuantumNous/new-api/relaykit/relayconvert/kitutil"
	"github.com/QuantumNous/new-api/relaykit/relayconvert/reasoning"
	"github.com/QuantumNous/new-api/relaykit/types"
)

func ApplyReasoning(ctx context.Context, req *dto.ClaudeRequest, info convmeta.Meta, source reasoning.Intent, crossProtocol bool) error {
	if req == nil {
		return nil
	}

	opts := convmeta.OptionsOf(info)
	baseModel := req.Model
	capabilityModel := baseModel
	suffix := reasoning.IntentFromState(convmeta.ReasoningStateOf(info))
	preserveSuffix := opts.ShouldPreserveThinkingSuffix(req.Model)
	if info != nil && opts.ShouldPreserveThinkingSuffix(info.GetOriginModelName()) {
		preserveSuffix = true
	}
	if preserveSuffix {
		suffix = reasoning.Intent{}
	}
	// A native Claude request without a host modifier is already in the target
	// protocol, including Claude-compatible proxies that keep native controls
	// instead of applying Anthropic model rules. Read portable effort for
	// accounting metadata, but do not run the capability renderer or rewrite
	// provider-native controls.
	if !crossProtocol && source.IsEmpty() && suffix.IsEmpty() {
		// 上游只认标准强度档位；Claude Code 的 UltraCode 是界面标签，必须先
		// 折算成 xhigh，否则原生通道会把标签原样发给上游并被 400 拒掉。
		if err := rewriteClaudeEffortAlias(req); err != nil {
			return err
		}
		if info != nil {
			effort := reasoning.NormalizeClaudeEffortLabel(req.GetEfforts())
			if effort == "" && req.Thinking != nil {
				switch {
				case req.Thinking.Type == "disabled":
					effort = string(reasoning.EffortNone)
				case req.Thinking.BudgetTokens != nil:
					effort = string(reasoning.EffortFromBudget(*req.Thinking.BudgetTokens))
				case req.Thinking.Type == "enabled" || req.Thinking.Type == "adaptive":
					effort = string(reasoning.ClaudeDefaultEffort(req.Model))
				}
			}
			info.SetReasoningEffort(effort)
		}
		return nil
	}

	native, diagnostics, err := reasoning.FromClaude(req)
	if err != nil {
		return err
	}
	convdiag.Add(ctx, diagnostics...)
	explicit, diagnostics, err := reasoning.MergeExplicit(native, source, req.Model)
	if err != nil {
		return err
	}
	convdiag.Add(ctx, diagnostics...)
	if info != nil && !reasoning.IsKnownClaudeModel(capabilityModel) && reasoning.IsKnownClaudeModel(info.GetOriginModelName()) {
		capabilityModel = info.GetOriginModelName()
	}
	intent, diagnostics, err := reasoning.MergeExplicitAndSuffix(explicit, suffix, req.Model)
	if err != nil {
		return err
	}
	convdiag.Add(ctx, diagnostics...)
	knownClaudeModel := reasoning.IsKnownClaudeModel(capabilityModel)
	if !knownClaudeModel && intent.Mode == reasoning.ModeAdaptive {
		// Cross-protocol pivots cannot safely assume that an unknown
		// Claude-compatible model implements Anthropic's adaptive mode. Render
		// the broadly supported manual form while retaining the requested
		// strength. Native Claude requests took the passthrough path above.
		intent.Mode = reasoning.ModeEnabled
		if intent.Effort == "" {
			intent.Effort = reasoning.EffortHigh
		}
	}
	requestEffort, err := reasoning.ParseClaudeEffort(req.GetEfforts())
	if err != nil {
		return err
	}
	if knownClaudeModel && intent.Mode == reasoning.ModeDisabled && (intent.Effort == "" || intent.Effort == reasoning.EffortNone) &&
		requestEffort != "" && requestEffort != reasoning.EffortNone {
		// Effort works without thinking, so the request's own effort is
		// rendered for the thinking-off state rather than left unchecked.
		intent.Effort = requestEffort
	}
	if req.MaxTokens == nil && intent.HasStrength() {
		// Adapter-provided defaults may be raised to accommodate an exact
		// cross-protocol budget. Values too small for manual thinking are
		// raised again by the renderer, which reports the change.
		minimum := uint(1280)
		if configuredDefault, configured := opts.Claude.DefaultMaxTokensFor(capabilityModel); configured && configuredDefault > 0 {
			minimum = uint(configuredDefault)
		}
		if reasoning.ClaudeUsesManualThinking(capabilityModel, intent) && *intent.BudgetTokens >= 0 {
			if *intent.BudgetTokens == math.MaxInt {
				return fmt.Errorf("thinking budget is too large to derive max_tokens")
			}
			required := uint(*intent.BudgetTokens) + 1
			const maxDerivedTokens = uint(math.MaxInt32 / 2)
			if required > maxDerivedTokens {
				return fmt.Errorf("thinking budget %d exceeds the supported conversion limit", *intent.BudgetTokens)
			}
			if minimum < required {
				minimum = required
			}
		}
		req.MaxTokens = &minimum
	}

	rendered, err := reasoning.RenderClaude(capabilityModel, intent, req.MaxTokens, opts.Claude.ThinkingAdapterBudgetTokensPercentage)
	if err != nil {
		return err
	}
	convdiag.Add(ctx, rendered.Diagnostics...)
	req.Model = baseModel
	if rendered.MaxTokens != nil {
		req.MaxTokens = rendered.MaxTokens
	}
	if rendered.Thinking != nil {
		req.Thinking = rendered.Thinking
	}
	outputEffort := rendered.OutputEffort
	// An effort the request still carries reaches a known model only at a
	// level it accepts, and is removed where the model takes none.
	rewriteRequestEffort := outputEffort == "" && knownClaudeModel && requestEffort != ""
	if rewriteRequestEffort {
		outputEffort = reasoning.ClaudeEffort(capabilityModel, requestEffort)
	}
	if outputEffort != "" || rewriteRequestEffort {
		outputConfig := make(map[string]any)
		if len(req.OutputConfig) > 0 {
			if kitutil.GetJsonType(req.OutputConfig) != "object" {
				return fmt.Errorf("Claude output_config must be a JSON object")
			}
			if err := kitutil.Unmarshal(req.OutputConfig, &outputConfig); err != nil {
				return fmt.Errorf("invalid Claude output_config: %w", err)
			}
			if outputConfig == nil {
				outputConfig = make(map[string]any)
			}
		}
		if outputEffort != "" {
			outputConfig["effort"] = string(outputEffort)
		} else {
			delete(outputConfig, "effort")
		}
		if len(outputConfig) == 0 {
			req.OutputConfig = nil
		} else {
			encoded, err := kitutil.Marshal(outputConfig)
			if err != nil {
				return fmt.Errorf("failed to marshal Claude output_config: %w", err)
			}
			req.OutputConfig = encoded
		}
	}
	if rendered.ClearSampling {
		if req.Temperature != nil || req.TopP != nil || req.TopK != nil {
			convdiag.Add(ctx, types.ConversionDiagnostic{
				Code:     "claude_sampling_removed",
				Path:     "temperature/top_p/top_k",
				Message:  fmt.Sprintf("model %q does not accept sampling controls with the selected thinking mode", capabilityModel),
				Severity: types.ConversionDiagnosticWarning,
				To:       types.RelayFormatClaude,
			})
		}
		req.Temperature = nil
		req.TopP = nil
		req.TopK = nil
	} else if rendered.ConstrainThinkingSampling {
		removedSampling := req.Temperature != nil || req.TopK != nil || req.TopP != nil && (*req.TopP < 0.95 || *req.TopP > 1)
		req.Temperature = nil
		req.TopK = nil
		if req.TopP != nil && (*req.TopP < 0.95 || *req.TopP > 1) {
			req.TopP = nil
		}
		if removedSampling {
			convdiag.Add(ctx, types.ConversionDiagnostic{
				Code:     "claude_sampling_constrained",
				Path:     "temperature/top_p/top_k",
				Message:  fmt.Sprintf("model %q accepts only top_p between 0.95 and 1 with manual thinking", capabilityModel),
				Severity: types.ConversionDiagnosticWarning,
				To:       types.RelayFormatClaude,
			})
		}
	}
	if info != nil && rendered.EffectiveEffort != "" {
		info.SetReasoningEffort(string(rendered.EffectiveEffort))
	}
	return nil
}

// rewriteClaudeEffortAlias 把请求里 Claude Code 的界面标签（UltraCode）折算
// 成它实际请求的强度。原生 Claude 通道原本逐字节透传请求体，但上游只接受
// 标准档位，带标签的请求会被上游以 400 拒掉，所以这里必须落盘改写。
// 请求体与每条消息上的 output_config 都要处理：客户端会把每轮强度写在
// 消息级 output_config 里，历史轮次同样会被上游校验。
func rewriteClaudeEffortAlias(req *dto.ClaudeRequest) error {
	if req == nil {
		return nil
	}
	if err := rewriteOutputConfigEffortAlias(&req.OutputConfig); err != nil {
		return err
	}
	for i := range req.Messages {
		if err := rewriteOutputConfigEffortAlias(&req.Messages[i].OutputConfig); err != nil {
			return err
		}
	}
	return nil
}

// rewriteOutputConfigEffortAlias 只改写 effort 这一个成员，其他成员保持原样。
func rewriteOutputConfigEffortAlias(raw *json.RawMessage) error {
	if raw == nil || len(*raw) == 0 || kitutil.GetJsonType(*raw) != "object" {
		return nil
	}
	var fields map[string]json.RawMessage
	if err := kitutil.Unmarshal(*raw, &fields); err != nil {
		// 结构异常交给后续转换报错，这里不改写也不掩盖。
		return nil
	}
	effortRaw, ok := fields["effort"]
	if !ok {
		return nil
	}
	var effort string
	if err := kitutil.Unmarshal(effortRaw, &effort); err != nil {
		return nil
	}
	canonical := reasoning.NormalizeClaudeEffortLabel(effort)
	if canonical == effort {
		return nil
	}
	encoded, err := kitutil.Marshal(canonical)
	if err != nil {
		return fmt.Errorf("failed to marshal Claude effort: %w", err)
	}
	fields["effort"] = encoded
	rewritten, err := kitutil.Marshal(fields)
	if err != nil {
		return fmt.Errorf("failed to marshal Claude output_config: %w", err)
	}
	*raw = rewritten
	return nil
}
