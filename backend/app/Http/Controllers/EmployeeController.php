<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreEmployeeRequest;
use App\Http\Requests\UpdateEmployeeRequest;
use App\Models\User;
use App\Services\Employees\EmployeeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class EmployeeController extends Controller
{
    protected EmployeeService $employeeService;

    public function __construct(EmployeeService $employeeService)
    {
        $this->employeeService = $employeeService;
    }

    /**
     * Display a listing of employees.
     */
    public function index(): JsonResponse
    {
        return response()->json($this->employeeService->getAll());
    }

    /**
     * Store a newly created employee.
     */
    public function store(StoreEmployeeRequest $request): JsonResponse
    {
        $employee = $this->employeeService->createEmployee($request->validated(), $request->user());

        return response()->json([
            'message' => 'Employee created successfully.',
            'employee' => $employee,
        ], 201);
    }

    /**
     * Update the specified employee.
     */
    public function update(UpdateEmployeeRequest $request, User $employee): JsonResponse
    {
        $updatedEmployee = $this->employeeService->updateEmployee($employee, $request->validated(), $request->user());

        return response()->json([
            'message' => 'Employee updated successfully.',
            'employee' => $updatedEmployee,
        ]);
    }

    /**
     * Toggle status (active/inactive) for the employee.
     */
    public function toggle(Request $request, User $employee): JsonResponse
    {
        $updatedEmployee = $this->employeeService->toggleStatus($employee, $request->user());

        return response()->json([
            'message' => 'Employee status toggled successfully.',
            'employee' => $updatedEmployee,
        ]);
    }

    /**
     * Resend the staff verification email (admin action).
     * Generates a fresh token + temp password and re-locks the account until verified.
     */
    public function resendVerification(Request $request, User $employee): JsonResponse
    {
        try {
            $this->employeeService->resendVerification($employee, $request->user());
        } catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) {
            throw $e;
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error("Failed to resend verification email for user {$employee->id}: " . $e->getMessage(), ['exception' => $e, 'error_reference' => \App\Support\ErrorReference::current()]);
            $reference = \App\Support\ErrorReference::current();
            return response()->json([
                'message'   => "The verification email could not be sent. Check the employee's email address and try again later. If it keeps failing, tell the system admin this code: {$reference}.",
                'reference' => $reference,
            ], 500);
        }

        return response()->json([
            'message' => "Verification email resent to {$employee->email}. The account has been re-locked until they click the new link.",
        ]);
    }
}
